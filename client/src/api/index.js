import axios from 'axios'

const api = axios.create({ baseURL: '/api', withCredentials: true })

// 401：会话失效 → 清本地登录态并跳登录页（仅跳一次，防白屏循环）
// 403：普通用户越权「写操作」→ 提示无权限；读取(GET)无权限模块属预期（菜单已隐藏），静默处理不弹窗
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response && error.response.status
    if (status === 401) {
      localStorage.removeItem('asset_user')
      if (!location.hash.includes('/login')) location.hash = '#/login'
    } else if (status === 403) {
      const method = (error.config && error.config.method ? error.config.method : 'get').toLowerCase()
      // 仅对增删改等写操作弹「无权限」提示；普通用户读取无权模块是预期行为，不弹窗避免骚扰
      if (method !== 'get') {
        import('element-plus').then(({ ElMessage }) => ElMessage.error('无权限：该操作仅管理员可执行'))
      }
    }
    return Promise.reject(error)
  }
)

// 仪表盘
export const getDashboardStats = (params) => api.get('/dashboard/stats', { params }).then(r => r.data)
// 当前登录用户（用于连通性探测，对所有登录用户开放，不含权限限制）
export const getMe = () => api.get('/auth/me').then(r => r.data)

// 资产
export const getAssets = (params) => api.get('/assets', { params }).then(r => r.data)
export const getAsset = (id) => api.get(`/assets/${id}`).then(r => r.data)
export const createAsset = (data) => api.post('/assets', data).then(r => r.data)
export const updateAsset = (id, data) => api.put(`/assets/${id}`, data).then(r => r.data)
export const deleteAsset = (id) => api.delete(`/assets/${id}`).then(r => r.data)
// 主机-配件绑定
export const bindAsset = (id, parent_id) => api.put(`/assets/${id}/bind`, { parent_id }).then(r => r.data)
export const unbindAsset = (id, remark) => api.delete(`/assets/${id}/bind`, { data: { remark } }).then(r => r.data)

// 交易流水
export const getTransactions = (params) => api.get('/transactions', { params }).then(r => r.data)
export const checkoutAsset = (data) => api.post('/transactions/checkout', data).then(r => r.data)
export const returnAsset = (data) => api.post('/transactions/return', data).then(r => r.data)
export const scrapAsset = (data) => api.post('/transactions/scrap', data).then(r => r.data)

// 品牌型号
export const getBrandModels = (params) => api.get('/transactions/brand-models', { params }).then(r => r.data)
export const createBrandModel = (data) => api.post('/transactions/brand-models', data).then(r => r.data)
export const deleteBrandModel = (id) => api.delete(`/transactions/brand-models/${id}`).then(r => r.data)

// 分类
export const getCategories = () => api.get('/categories').then(r => r.data)
export const createCategory = (data) => api.post('/categories', data).then(r => r.data)
export const updateCategory = (id, data) => api.put(`/categories/${id}`, data).then(r => r.data)
export const deleteCategory = (id) => api.delete(`/categories/${id}`).then(r => r.data)

// 用户
export const getUsers = (params) => api.get('/users', { params }).then(r => r.data)
export const createUser = (data) => api.post('/users', data).then(r => r.data)
export const updateUser = (id, data) => api.put(`/users/${id}`, data).then(r => r.data)
export const deleteUser = (id) => api.delete(`/users/${id}`).then(r => r.data)
export const departUser = (id) => api.post(`/users/${id}/depart`).then(r => r.data)
export const reinstateUser = (id) => api.post(`/users/${id}/reinstate`).then(r => r.data)
export const getUserDetail = (id) => api.get(`/users/${id}/detail`).then(r => r.data)
export const batchImportUsers = (data) => api.post('/users/batch-import', data).then(r => r.data)
// 细粒度权限定义清单（管理员授权弹窗用）
export const getPermissionDefs = () => api.get('/users/permissions/defs').then(r => r.data)
// 下载工具
function downloadFile(url, filename) {
  api.get(url, { responseType: 'blob' }).then(r => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(r.data)
    a.download = filename
    a.click()
    URL.revokeObjectURL(a.href)
  })
}
export const exportAssets = () => downloadFile('/assets/export/csv', 'assets-export.csv')
export const downloadAssetTemplate = () => downloadFile('/assets/template', 'assets-import-template.csv')
export const exportUsers = () => downloadFile('/users/export/csv', 'users-export.csv')
export const downloadUserTemplate = () => downloadFile('/users/template', 'users-import-template.csv')
export const exportCategories = () => downloadFile('/categories/export/csv', 'categories-export.csv')
export const downloadCategoryTemplate = () => downloadFile('/categories/template', 'categories-import-template.csv')
// CSV/Excel 导入
export const batchImportAssetsCSV = (csv, xlsx) => api.post('/assets/batch-import-csv', { csv, xlsx }).then(r => r.data)
export const batchImportUsersCSV = (csv, xlsx) => api.post('/users/batch-import-csv', { csv, xlsx }).then(r => r.data)
export const batchImportCategoriesCSV = (csv) => api.post('/categories/batch-import-csv', { csv }).then(r => r.data)

// 部门
export const getDepartments = () => api.get('/departments').then(r => r.data)
export const createDepartment = (data) => api.post('/departments', data).then(r => r.data)
export const updateDepartment = (id, data) => api.put(`/departments/${id}`, data).then(r => r.data)
export const deleteDepartment = (id) => api.delete(`/departments/${id}`).then(r => r.data)

// 状态选项（管理员可增删）
export const getStatusOptions = () => api.get('/status-options').then(r => r.data)
export const createStatusOption = (data) => api.post('/status-options', data).then(r => r.data)
export const updateStatusOption = (id, data) => api.put(`/status-options/${id}`, data).then(r => r.data)
export const deleteStatusOption = (id) => api.delete(`/status-options/${id}`).then(r => r.data)

// 供应商
export const getSuppliers = (params) => api.get('/suppliers', { params }).then(r => r.data)
export const createSupplier = (data) => api.post('/suppliers', data).then(r => r.data)
export const updateSupplier = (id, data) => api.put(`/suppliers/${id}`, data).then(r => r.data)
export const deleteSupplier = (id) => api.delete(`/suppliers/${id}`).then(r => r.data)

// 维护记录
export const getMaintenance = (params) => api.get('/maintenance', { params }).then(r => r.data)
export const createMaintenance = (data) => api.post('/maintenance', data).then(r => r.data)
export const updateMaintenance = (id, data) => api.put(`/maintenance/${id}`, data).then(r => r.data)
export const deleteMaintenance = (id) => api.delete(`/maintenance/${id}`).then(r => r.data)

export { api }
export default api
