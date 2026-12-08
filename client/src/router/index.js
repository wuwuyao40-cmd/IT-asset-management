import { createRouter, createWebHashHistory } from 'vue-router'

const routes = [
  { path: '/login', name: 'Login', component: () => import('../views/Login.vue'), meta: { title: '登录', public: true }},
  { path: '/force-change-password', name: 'ForceChangePassword', component: () => import('../views/ForceChangePassword.vue'), meta: { title: '修改初始密码' }},
  { path: '/', redirect: '/dashboard' },
  { path: '/dashboard', name: 'Dashboard', component: () => import('../views/Dashboard.vue'), meta: { title: '仪表盘', icon: 'DataLine', roles: ['admin','user'], perm: 'dashboard' }},
  { path: '/assets', name: 'Assets', component: () => import('../views/Assets.vue'), meta: { title: '资产台账', icon: 'Monitor', roles: ['admin','user'] }},
  { path: '/my-assets', name: 'MyAssets', component: () => import('../views/Assets.vue'), meta: { title: '我的资产', icon: 'User', roles: ['admin','user'], mine: true }},
  { path: '/assets/:id', name: 'AssetDetail', component: () => import('../views/AssetDetail.vue'), meta: { title: '资产详情', roles: ['admin','user'] }},
  { path: '/checkin', name: 'CheckIn', component: () => import('../views/CheckIn.vue'), meta: { title: '入库登记', icon: 'Download', roles: ['admin','user'], perm: 'checkin' }},
  { path: '/checkout', name: 'CheckOut', component: () => import('../views/CheckOut.vue'), meta: { title: '出库领用', icon: 'Upload', roles: ['admin','user'], perm: 'checkout' }},
  { path: '/return', name: 'Return', component: () => import('../views/AssetReturn.vue'), meta: { title: '归还入库', icon: 'Refresh', roles: ['admin','user'], perm: 'return' }},
  { path: '/transactions', name: 'Transactions', component: () => import('../views/Transactions.vue'), meta: { title: '操作流水', icon: 'List', roles: ['admin','user'], perm: 'transactions' }},
  { path: '/users', name: 'Users', component: () => import('../views/Users.vue'), meta: { title: '用户管理', icon: 'User', roles: ['admin','user'], perm: 'users' }},
  { path: '/users/:id', name: 'UserDetail', component: () => import('../views/UserDetail.vue'), meta: { title: '用户详情', roles: ['admin','user'], perm: 'users' }},
  { path: '/departments', name: 'Departments', component: () => import('../views/Departments.vue'), meta: { title: '部门管理', icon: 'OfficeBuilding', roles: ['admin','user'], perm: 'departments' }},
  { path: '/suppliers', name: 'Suppliers', component: () => import('../views/Suppliers.vue'), meta: { title: '供应商管理', icon: 'Truck', roles: ['admin','user'], perm: 'suppliers' }},
  { path: '/categories', name: 'Categories', component: () => import('../views/Categories.vue'), meta: { title: '分类管理', icon: 'Collection', roles: ['admin','user'], perm: 'categories' }},
  { path: '/maintenance', name: 'Maintenance', component: () => import('../views/Maintenance.vue'), meta: { title: '维护记录', icon: 'Tools', roles: ['admin','user'], perm: 'maintenance' }},
  { path: '/brand-models', name: 'BrandModels', component: () => import('../views/BrandModels.vue'), meta: { title: '品牌型号', icon: 'Coin', roles: ['admin','user'], perm: 'brand_models' }},
  { path: '/recycle-bin', name: 'RecycleBin', component: () => import('../views/RecycleBin.vue'), meta: { title: '回收站', icon: 'DeleteFilled', roles: ['admin','user'], perm: 'recycle' }},
  { path: '/status-options', name: 'StatusManage', component: () => import('../views/StatusManage.vue'), meta: { title: '状态管理', icon: 'SetUp', roles: ['admin','user'], perm: 'status' }},
  { path: '/profile', name: 'Profile', component: () => import('../views/Profile.vue'), meta: { title: '个人设置', icon: 'UserFilled', roles: ['admin','user'] }},
]

const router = createRouter({
  history: createWebHashHistory(),
  routes
})

// 导航守卫
router.beforeEach((to, from, next) => {
  const userStr = localStorage.getItem('asset_user')
  const user = userStr ? JSON.parse(userStr) : null

  // 公开页面（登录页）直接放行
  if (to.meta.public) {
    // 已登录用户访问登录页，跳到其默认首页
    if (user && to.path === '/login') return next(user.role === 'admin' ? '/dashboard' : '/my-assets')
    return next()
  }

  // 未登录 → 跳登录页
  if (!user) return next('/login')

  // 首登/弱口令强制改密：未完成前只能停在改密页；已完成的访问改密页则送回首页
  const mcp = user.must_change_password === true
  if (mcp && to.path !== '/force-change-password') return next('/force-change-password')
  if (!mcp && to.path === '/force-change-password') return next(user.role === 'admin' ? '/dashboard' : '/my-assets')

  // 根路径按角色分流
  if (to.path === '/') {
    return next(user.role === 'admin' ? '/dashboard' : '/my-assets')
  }

  // 角色不满足（如普通用户访问仅管理员路由）→ 跳其默认首页
  const roles = to.meta.roles
  if (roles && !roles.includes(user.role)) {
    return next(user.role === 'admin' ? '/dashboard' : '/my-assets')
  }

  // 细粒度权限校验：需要 meta.perm 且当前用户不具备 → 跳默认首页并提示
  if (to.meta.perm) {
    const perms = user.permissions || []
    const ok = user.role === 'admin' || perms.includes(to.meta.perm)
    if (!ok) {
      const msg = '您没有「' + (to.meta.title || '该模块') + '」的访问权限，如需开通请联系管理员'
      if (typeof window !== 'undefined' && window.ElMessage) window.ElMessage.warning(msg)
      return next(user.role === 'admin' ? '/dashboard' : '/my-assets')
    }
  }

  next()
})

export default router
