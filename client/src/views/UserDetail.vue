<template>
  <div v-loading="loading">
    <el-button size="small" @click="$router.back()" :icon="ArrowLeft" style="margin-bottom:16px">返回</el-button>
    <!-- 离职/复职入口（与用户管理列表一致；管理员不可操作） -->
    <div v-if="user && user.role!=='admin'" style="margin-bottom:16px;display:flex;gap:8px;align-items:center">
      <el-button v-if="user.status!=='departed'" size="small" type="warning" :icon="SwitchButton" @click="handleDepart">办理离职</el-button>
      <el-button v-else size="small" type="success" :icon="RefreshLeft" @click="handleReinstate">复职</el-button>
    </div>

    <el-descriptions v-if="user" title="用户详情" :column="3" border>
      <el-descriptions-item label="姓名" :span="1">
        <span style="font-weight:600;font-size:15px">{{ user.name }}</span>
      </el-descriptions-item>
      <el-descriptions-item label="角色" :span="1">
        <el-tag :type="user.role === 'admin' ? 'danger' : 'info'" effect="dark" size="small">
          {{ user.role === 'admin' ? '管理员' : '普通用户' }}
        </el-tag>
      </el-descriptions-item>
      <el-descriptions-item label="状态" :span="1">
        <el-tag v-if="user.status==='departed'" type="danger" effect="dark" size="small">离职</el-tag>
        <el-tag v-else type="success" effect="dark" size="small">在职</el-tag>
        <span v-if="user.departed_at" style="font-size:12px;color:#909399;margin-left:8px">离职于 {{ user.departed_at }}</span>
      </el-descriptions-item>
      <el-descriptions-item label="部门">{{ user.department_name || '未分配' }}</el-descriptions-item>
      <el-descriptions-item label="工号">{{ user.job_number || '-' }}</el-descriptions-item>
      <el-descriptions-item label="职位">{{ user.position || '-' }}</el-descriptions-item>
      <el-descriptions-item label="邮箱">{{ user.email || '-' }}</el-descriptions-item>
      <el-descriptions-item label="手机">{{ user.phone || '-' }}</el-descriptions-item>
      <el-descriptions-item label="权限">
        <el-tag v-if="user.role === 'admin'" size="small" type="danger" effect="plain">全部</el-tag>
        <template v-else>
          <el-tag v-if="permCount === 0" size="small" type="info" effect="plain">无</el-tag>
          <el-tag v-else size="small" type="success" effect="plain">{{ permCount }} 项</el-tag>
        </template>
      </el-descriptions-item>
      <el-descriptions-item label="创建时间" :span="3">{{ user.created_at || '-' }}</el-descriptions-item>
    </el-descriptions>

    <!-- 名下资产 -->
    <div class="chart-container" style="margin-top:20px">
      <div class="chart-title">
        <el-icon style="vertical-align:-2px;margin-right:4px"><Box /></el-icon>名下资产
        <el-tag size="small" type="info" effect="plain" style="margin-left:8px">{{ assets.length }} 个</el-tag>
      </div>
      <div v-if="assets.length === 0" style="text-align:center;padding:24px;color:#909399;font-size:14px">
        该用户名下暂无资产
      </div>
      <el-table v-else :data="assets" stripe @row-click="goAsset" style="cursor:pointer">
        <el-table-column prop="asset_no" label="资产编号" width="150" />
        <el-table-column prop="name" label="名称" min-width="160" />
        <el-table-column label="分类" width="120">
          <template #default="{ row }">{{ row.category_name || '-' }}</template>
        </el-table-column>
        <el-table-column label="品牌型号" width="170">
          <template #default="{ row }">{{ (row.brand || '') + ' ' + (row.model || '') || '-' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag :color="statusHex(row.status)" effect="dark" size="small">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click.stop="goAsset(row)">查看</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 历史使用资产（按领用-归还流水回溯，离职清退后仍可查看） -->
    <div class="chart-container" style="margin-top:20px">
      <div class="chart-title">
        <el-icon style="vertical-align:-2px;margin-right:4px"><Clock /></el-icon>历史使用资产
        <el-tag size="small" type="info" effect="plain" style="margin-left:8px">{{ history.length }} 条</el-tag>
        <span style="font-size:12px;font-weight:400;color:#909399;margin-left:8px">含已归还及离职清退设备，按领用周期展示</span>
      </div>
      <div v-if="history.length === 0" style="text-align:center;padding:24px;color:#909399;font-size:14px">
        暂无历史领用记录
      </div>
      <el-table v-else :data="history" stripe @row-click="row => goAsset({ id: row.asset_id })" style="cursor:pointer">
        <el-table-column prop="asset_no" label="资产编号" width="150" />
        <el-table-column prop="asset_name" label="名称" min-width="160" />
        <el-table-column label="领用时间" width="170">
          <template #default="{ row }">{{ row.checkout_at || '-' }}</template>
        </el-table-column>
        <el-table-column label="归还时间" width="170">
          <template #default="{ row }">
            <span v-if="row.return_at">{{ row.return_at }}</span>
            <el-tag v-else size="small" type="warning" effect="plain">未找到归还记录</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="当前状态" width="110">
          <template #default="{ row }">
            <el-tag :color="statusHex(row.current_status)" effect="dark" size="small">
              {{ row.deleted ? '已删除' : (statusLabel(row.current_status) || '-') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click.stop="goAsset({ id: row.asset_id })">查看</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, SwitchButton, RefreshLeft, Clock } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { getUserDetail, departUser, reinstateUser } from '../api/index.js'
import { useStatusStore } from '../store/status.js'

const route = useRoute()
const router = useRouter()
const statusStore = useStatusStore()
const loading = ref(false)
const user = ref(null)
const assets = ref([])
const history = ref([])

// 解析权限数量（兼容数组或 JSON 字符串）
const permCount = computed(() => {
  const p = user.value && user.value.permissions
  if (Array.isArray(p)) return p.length
  if (typeof p === 'string' && p.trim()) {
    try { return JSON.parse(p).length } catch { return 0 }
  }
  return 0
})

function statusHex(s) { return statusStore.hexOf(s) }
function statusLabel(s) { return statusStore.labelOf(s) }
function goAsset(row) { if (row && row.id) router.push('/assets/' + row.id) }

// 办理离职（清退名下资产 + 标记离职）
async function handleDepart() {
  if (!user.value) return
  const n = assets.value.length
  try {
    await ElMessageBox.confirm(
      `确认办理「${user.value.name}」离职？${n > 0 ? `其名下 ${n} 个资产将被强制清退归还入库。` : '该用户名下无资产。'}`,
      '办理离职', { confirmButtonText: '确认离职', cancelButtonText: '取消', type: 'warning' }
    )
  } catch (e) { return }
  const r = await departUser(user.value.id)
  if (r.code === 200) { ElMessage.success(r.message || '已办理离职'); refresh() }
  else ElMessage.error(r.message || '操作失败')
}
// 复职
async function handleReinstate() {
  if (!user.value) return
  try {
    await ElMessageBox.confirm(
      `确认将「${user.value.name}」恢复为在职（可重新登录并领用设备）？`,
      '复职', { confirmButtonText: '确认复职', cancelButtonText: '取消', type: 'info' }
    )
  } catch (e) { return }
  const r = await reinstateUser(user.value.id)
  if (r.code === 200) { ElMessage.success(r.message || '已复职'); refresh() }
  else ElMessage.error(r.message || '操作失败')
}
// 重新拉取详情（离职/复职后刷新状态与资产）
async function refresh() {
  loading.value = true
  try {
    const r = await getUserDetail(route.params.id)
    if (r.code === 200) {
      user.value = r.data.user
      assets.value = r.data.assets || []
      history.value = r.data.history || []
    }
  } catch (e) {}
  loading.value = false
}

onMounted(async () => {
  // 确保状态字典已加载（幂等；保证名下资产的状态标签颜色正确，即使本页是全站首个访问页）
  if (!statusStore.loaded) await statusStore.load()
  loading.value = true
  try {
    const r = await getUserDetail(route.params.id)
    if (r.code === 200) {
      user.value = r.data.user
      assets.value = r.data.assets || []
      history.value = r.data.history || []
    }
  } catch (e) {}
  loading.value = false
})
</script>
