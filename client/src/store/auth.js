import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { api } from '../api/index.js'

export const useAuthStore = defineStore('auth', () => {
  const user = ref(JSON.parse(localStorage.getItem('asset_user') || 'null'))

  const isLoggedIn = computed(() => user.value !== null)
  const isAdmin = computed(() => user.value?.role === 'admin')
  const userName = computed(() => user.value?.name || '')
  // 首登/弱口令待改密标记（服务端 login/me 下发，JWT 同步携带）
  const mustChangePwd = computed(() => user.value?.must_change_password === true)
  // 当前用户被授予的细粒度权限（管理员隐式拥有全部）
  const permissions = computed(() => user.value?.permissions || [])
  function hasPerm(key) {
    if (user.value?.role === 'admin') return true
    return (permissions.value || []).includes(key)
  }

  function login(userData) {
    user.value = userData
    localStorage.setItem('asset_user', JSON.stringify(userData))
  }

  // 用服务端最新数据刷新本地用户态（如管理员改了权限后）
  function setUser(userData) {
    user.value = userData
    localStorage.setItem('asset_user', JSON.stringify(userData))
  }

  async function logout() {
    try { await api.post('/auth/logout') } catch (e) { /* 即使失败也清本地态 */ }
    user.value = null
    localStorage.removeItem('asset_user')
  }

  return { user, isLoggedIn, isAdmin, userName, mustChangePwd, permissions, hasPerm, login, setUser, logout }
})
