// 权限定义清单：主管理员可逐项单独授予普通用户。
// key 与后端 requirePerm(key)、前端 hasPerm(key) 一一对应。
const PERMISSIONS = [
  { key: 'dashboard', label: '仪表盘', group: '数据视图' },
  { key: 'transactions', label: '操作流水', group: '数据视图' },

  { key: 'asset_write', label: '资产增删改', group: '资产管理' },
  { key: 'checkin', label: '入库登记', group: '资产管理' },
  { key: 'checkout', label: '出库领用', group: '资产管理' },
  { key: 'return', label: '归还入库', group: '资产管理' },
  { key: 'asset_import', label: '资产导入', group: '资产管理' },
  { key: 'asset_export', label: '资产导出', group: '资产管理' },

  { key: 'users', label: '用户管理', group: '系统管理' },
  { key: 'departments', label: '部门管理', group: '系统管理' },
  { key: 'suppliers', label: '供应商管理', group: '系统管理' },
  { key: 'categories', label: '分类管理', group: '系统管理' },
  { key: 'brand_models', label: '品牌型号管理', group: '系统管理' },
  { key: 'maintenance', label: '维护记录', group: '系统管理' },
  { key: 'status', label: '状态管理', group: '系统管理' },
  { key: 'recycle', label: '回收站', group: '系统管理' }
]

const PERMISSION_KEYS = PERMISSIONS.map(p => p.key)

module.exports = { PERMISSIONS, PERMISSION_KEYS }
