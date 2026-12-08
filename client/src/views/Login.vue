<template>
  <div class="login-page">
    <div class="login-card">
      <div class="login-header">
        <div class="logo-icon"><el-icon :size="36"><Monitor /></el-icon></div>
        <h2>IT资产管理系统</h2>
        <p class="login-desc">请输入账号密码登录</p>
      </div>

      <!-- 登录 -->
      <el-form :model="loginForm" @submit.prevent="handleLogin" size="large">
        <el-form-item label="姓名" required>
          <el-input v-model="loginForm.name" placeholder="请输入您的姓名" autocomplete="off" />
        </el-form-item>
        <el-form-item label="密码" required>
          <el-input v-model="loginForm.password" type="password" placeholder="默认密码 123456" show-password @keyup.enter="handleLogin" />
        </el-form-item>
        <el-button type="primary" size="large" :loading="loading" @click="handleLogin" style="width:100%">登 录</el-button>
        <div style="text-align:center;margin-top:14px">
          <span style="font-size:12px;color:#909399">账号由管理员统一开通，如需登录请联系管理员</span>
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

const loginForm = ref({ name: '', password: '' })

async function handleLogin() {
  if (!loginForm.value.name) { ElMessage.warning('请输入姓名'); return }
  if (!loginForm.value.password) { ElMessage.warning('请输入密码'); return }
  loading.value = true
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(loginForm.value)
    })
    const data = await res.json()
    if (data.code === 200) {
      auth.login(data.data)
      if (data.data.must_change_password) {
        router.push('/force-change-password')
      } else {
        ElMessage.success(`欢迎回来，${data.data.name}！`)
        router.push('/dashboard')
      }
    } else {
      ElMessage.error(data.message)
    }
  } catch (e) { ElMessage.error('登录失败，请检查网络') }
  loading.value = false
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
.login-header { text-align: center; margin-bottom: 28px; }
.logo-icon {
  width: 64px; height: 64px; background: linear-gradient(135deg, #409eff, #337ecc);
  border-radius: 16px; display: inline-flex; align-items: center; justify-content: center;
  color: #fff; margin-bottom: 12px;
}
.login-header h2 { font-size: 20px; color: #303133; margin: 0 0 4px; }
.login-desc { font-size: 13px; color: #909399; margin: 0; }
</style>
