<template>
  <div class="login-page">
    <div class="login-card">
      <div class="login-header">
        <div class="logo-icon"><el-icon :size="36"><Lock /></el-icon></div>
        <h2>请修改初始密码</h2>
        <p class="login-desc">为保障账号安全，首次登录需设置新密码</p>
      </div>

      <el-alert type="warning" show-icon :closable="false" style="margin-bottom:18px"
        title="当前使用的是管理员分配的初始密码，修改后才能继续使用系统" />

      <el-form :model="form" size="large" @submit.prevent="handleSubmit">
        <el-form-item label="原密码" required>
          <el-input v-model="form.old_password" type="password" placeholder="请输入管理员设置的初始密码" show-password autocomplete="off" />
        </el-form-item>
        <el-form-item label="新密码" required>
          <el-input v-model="form.new_password" type="password" placeholder="至少 8 位，需包含字母和数字" show-password autocomplete="off" />
        </el-form-item>
        <el-form-item label="确认新密码" required>
          <el-input v-model="form.confirm_password" type="password" placeholder="再次输入新密码" show-password autocomplete="off" @keyup.enter="handleSubmit" />
        </el-form-item>
        <el-button type="primary" size="large" :loading="loading" @click="handleSubmit" style="width:100%">确认修改并进入系统</el-button>
        <div style="text-align:center;margin-top:14px">
          <el-link type="info" :underline="false" style="font-size:12px" @click="handleLogout">退出登录</el-link>
        </div>
      </el-form>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useAuthStore } from '../store/auth.js'

const router = useRouter()
const auth = useAuthStore()
const loading = ref(false)
const form = ref({ old_password: '', new_password: '', confirm_password: '' })

async function handleSubmit() {
  const f = form.value
  if (!f.old_password) { ElMessage.warning('请输入原密码'); return }
  if (!f.new_password || f.new_password.length < 8) { ElMessage.warning('新密码至少 8 位'); return }
  if (!/[A-Za-z]/.test(f.new_password) || !/[0-9]/.test(f.new_password)) { ElMessage.warning('新密码需同时包含字母和数字'); return }
  if (f.new_password === f.old_password) { ElMessage.warning('新密码不能与原密码相同'); return }
  if (f.new_password !== f.confirm_password) { ElMessage.warning('两次输入的新密码不一致'); return }
  loading.value = true
  try {
    const res = await fetch('/api/auth/change-password', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: auth.user.id, old_password: f.old_password, new_password: f.new_password })
    })
    const r = await res.json()
    if (r.code === 200) {
      // 本地态清标记，路由守卫即刻放行
      auth.setUser({ ...auth.user, must_change_password: false })
      ElMessage.success('密码修改成功，欢迎回来！')
      router.push(auth.user.role === 'admin' ? '/dashboard' : '/my-assets')
    } else {
      ElMessage.error(r.message || '修改失败')
    }
  } catch (e) { ElMessage.error('修改失败，请检查网络') }
  loading.value = false
}

async function handleLogout() {
  await auth.logout()
  router.push('/login')
}
</script>

<style scoped>
.login-page {
  height: 100vh; display: flex; align-items: center; justify-content: center;
  background: linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%);
}
.login-card {
  width: 400px; background: rgba(255,255,255,0.95); border-radius: 16px;
  padding: 36px; box-shadow: 0 20px 60px rgba(0,0,0,0.3);
}
.login-header { text-align: center; margin-bottom: 20px; }
.logo-icon {
  width: 64px; height: 64px; background: linear-gradient(135deg, #e6a23c, #b88230);
  border-radius: 16px; display: inline-flex; align-items: center; justify-content: center;
  color: #fff; margin-bottom: 12px;
}
.login-header h2 { font-size: 20px; color: #303133; margin: 0 0 4px; }
.login-desc { font-size: 13px; color: #909399; margin: 0; }
</style>
