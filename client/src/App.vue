<template>
  <div v-if="!auth.isLoggedIn || auth.mustChangePwd" class="app-login-wrapper">
    <router-view />
  </div>
  <div v-else class="app-container">
    <!-- 侧边栏 -->
    <div class="sidebar">
      <div class="sidebar-header">
        <h2><el-icon :size="22"><Monitor /></el-icon>资产管理系统</h2>
        <div class="subtitle">IT Asset Management</div>
      </div>
      <div class="sidebar-menu">
        <router-link v-for="item in filteredMenu" :key="item.path" :to="item.path" class="menu-item"
          :class="{ active: $route.path === item.path || ($route.path.startsWith(item.path + '/') && item.path !== '/') }">
          <el-icon class="icon"><component :is="item.icon" /></el-icon>
          <span>{{ item.title }}</span>
        </router-link>
      </div>
      <div class="sidebar-footer">
        <div class="user-info-bar">
          <router-link to="/profile" class="user-avatar-link">
            <div class="user-avatar-sm">{{ auth.userName.charAt(0) }}</div>
          </router-link>
          <div class="user-detail">
            <router-link to="/profile" class="user-name-sm" style="text-decoration:none;color:#fff">{{ auth.userName }}</router-link>
            <div class="user-role-tag">
              <el-tag v-if="auth.isAdmin" size="small" type="danger" effect="dark">管理员</el-tag>
              <el-tag v-else size="small" type="info" effect="plain">用户</el-tag>
            </div>
          </div>
          <router-link to="/profile" style="color:rgba(255,255,255,0.5);margin-left:auto;padding:4px;text-decoration:none" title="个人设置">
            <el-icon :size="16"><Setting /></el-icon>
          </router-link>
        </div>
      </div>
    </div>

    <!-- 主内容区 -->
    <div class="main-content">
      <div class="page-header">
        <h3>{{ currentTitle }}</h3>
        <div class="header-actions">
          <el-tag v-if="auth.isAdmin" type="danger" size="small" effect="plain">管理员</el-tag>
          <el-tag v-else type="info" size="small" effect="plain">普通用户</el-tag>
          <el-tag type="success" size="small" effect="plain" style="margin-left:8px" v-if="serverStatus === 'connected'">已连接</el-tag>
        </div>
      </div>
      <div class="page-body">
        <router-view :key="route.name" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessageBox, ElMessage } from 'element-plus'
import { useAuthStore } from './store/auth.js'
import { useStatusStore } from './store/status.js'
import { getMe } from './api/index.js'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const statusStore = useStatusStore()
const serverStatus = ref('checking')

const allMenu = [
  { path: '/dashboard', title: '仪表盘', icon: 'DataLine', roles: ['admin','user'], perm: 'dashboard' },
  { path: '/my-assets', title: '我的资产', icon: 'User', roles: ['admin','user'] },
  { path: '/assets', title: '资产台账', icon: 'Monitor', roles: ['admin','user'], permLabel: { user: '资产查询' } },
  { path: '/checkin', title: '入库登记', icon: 'Download', roles: ['admin','user'], perm: 'checkin' },
  { path: '/checkout', title: '出库领用', icon: 'Upload', roles: ['admin','user'], perm: 'checkout' },
  { path: '/return', title: '归还入库', icon: 'Refresh', roles: ['admin','user'], perm: 'return' },
  { path: '/transactions', title: '操作流水', icon: 'List', roles: ['admin','user'], perm: 'transactions' },
  { type: 'divider' },
  { path: '/users', title: '用户管理', icon: 'User', roles: ['admin','user'], perm: 'users' },
  { path: '/departments', title: '部门管理', icon: 'OfficeBuilding', roles: ['admin','user'], perm: 'departments' },
  { path: '/suppliers', title: '供应商管理', icon: 'Truck', roles: ['admin','user'], perm: 'suppliers' },
  { path: '/categories', title: '分类管理', icon: 'Collection', roles: ['admin','user'], perm: 'categories' },
  { path: '/brand-models', title: '品牌型号', icon: 'Coin', roles: ['admin','user'], perm: 'brand_models' },
  { path: '/maintenance', title: '维护记录', icon: 'Tools', roles: ['admin','user'], perm: 'maintenance' },
  { path: '/status-options', title: '状态管理', icon: 'SetUp', roles: ['admin','user'], perm: 'status' },
  { type: 'divider' },
  { path: '/recycle-bin', title: '回收站', icon: 'DeleteFilled', roles: ['admin','user'], perm: 'recycle' },
]

const filteredMenu = computed(() => {
  return allMenu.filter(item => {
    if (item.type === 'divider') return true
    // 角色不满足直接隐藏
    if (!item.roles.includes(auth.user?.role)) return false
    // 需要特定权限但当前用户没有 → 隐藏（管理员始终可见）
    if (item.perm && !auth.hasPerm(item.perm)) return false
    return true
  }).map(item => {
    // 普通用户的「资产台账」显示为「资产查询」（只读全局搜索）
    if (item.path === '/assets' && item.permLabel && item.permLabel[auth.user?.role]) {
      return { ...item, title: item.permLabel[auth.user.role] }
    }
    return item
  })
})

const currentTitle = computed(() => {
  const item = allMenu.find(m => m.path === route.path)
  return item ? item.title : (route.meta?.title || '')
})

function handleLogout() {
  ElMessageBox.confirm('确认退出登录？', '提示', { confirmButtonText: '退出', cancelButtonText: '取消', type: 'info' }).then(() => {
    auth.logout()
    router.push('/login')
    ElMessage.success('已退出')
  }).catch(() => {})
}

onMounted(async () => {
  // 未登录时不触发 API 调用（避免 401 导致 status store 卡死）
  if (!auth.user) return
  statusStore.load()
  try {
    // 用无权限限制的 /auth/me 探测连通性（普通用户也能 200），避免误报「已断开」
    await getMe()
    serverStatus.value = 'connected'
  } catch {
    serverStatus.value = 'disconnected'
  }
})
</script>

<style scoped>
.app-login-wrapper { height: 100vh; }
.user-info-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
}
.user-avatar-sm {
  width: 32px; height: 32px;
  border-radius: 50%;
  background: linear-gradient(135deg, #409eff, #67c23a);
  color: #fff;
  display: flex; align-items: center; justify-content: center;
  font-size: 13px; font-weight: 600;
  flex-shrink: 0;
}
.user-detail { flex: 1; min-width: 0; }
.user-name-sm { font-size: 13px; color: #fff; font-weight: 500; }
.user-role-tag { line-height: 1; margin-top: 2px; }
</style>
