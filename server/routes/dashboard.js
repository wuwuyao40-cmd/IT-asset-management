const express = require('express');
const router = express.Router();
const { requirePerm } = require('../lib/auth');

// 细粒度权限：仪表盘需 'dashboard' 权限（管理员始终放行）
router.use(requirePerm('dashboard'));
const { getDb } = require('../db/init');

router.get('/stats', (req, res) => {
  try {
    const db = getDb();
    // 未删除条件：带别名和不带别名的版本
    const nd = 'deleted_at IS NULL';
    const anda = 'a.deleted_at IS NULL';

    const totalAssets = db.prepare(`SELECT COUNT(*) as v FROM assets a WHERE ${anda}`).get().v;

    const allStatus = ['IN_STOCK','IN_USE','MAINTAINING','SCRAPPED'];
    const statusMap = {};
    for (const s of allStatus) {
      const r = db.prepare(`SELECT COUNT(*) as v FROM assets WHERE status=? AND ${nd}`).get(s);
      statusMap[s] = r.v;
    }

    const categoryStats = db.prepare(`
      SELECT c.name, COUNT(a.id) as v
      FROM categories c LEFT JOIN assets a ON c.id = a.category_id AND a.status IS NOT NULL AND ${anda}
      WHERE c.parent_id IS NOT NULL
      GROUP BY c.id, c.name ORDER BY v DESC LIMIT 10
    `).all();

    const deptStats = db.prepare(`
      SELECT d.name, COUNT(a.id) as v
      FROM departments d
      LEFT JOIN users u ON u.department_id = d.id
      LEFT JOIN assets a ON a.current_user_id = u.id AND a.status='IN_USE' AND ${anda}
      GROUP BY d.id, d.name ORDER BY v DESC
    `).all();

    const monthAdded = db.prepare(`SELECT COUNT(*) as v FROM assets WHERE ${nd} AND strftime('%Y-%m', created_at)=strftime('%Y-%m','now')`).get().v;

    const monthMaintCost = db.prepare(`SELECT COALESCE(SUM(cost),0) as v FROM maintenance_records WHERE strftime('%Y-%m',maintenance_date)=strftime('%Y-%m','now')`).get().v;

    const expiringSoon = db.prepare(`
      SELECT COUNT(*) as v FROM assets
      WHERE ${nd} AND warranty_expire IS NOT NULL AND warranty_expire!=''
      AND warranty_expire BETWEEN date('now') AND date('now','+30 days')
    `).get().v;

    const totalValue = db.prepare(`SELECT COALESCE(SUM(purchase_price),0) as v FROM assets WHERE ${nd}`).get().v;

    // 最近操作流水：最新 10 条（关联资产名/使用人/部门）
    const recentTransactions = db.prepare(`
      SELECT t.id, t.asset_id, t.type, t.operator_name, t.remark, t.created_at,
        a.asset_no, a.name as asset_name, a.status as asset_status,
        u.name as user_name, d.name as department_name
      FROM asset_transactions t
        LEFT JOIN assets a ON t.asset_id = a.id
        LEFT JOIN users u ON t.user_id = u.id
        LEFT JOIN departments d ON t.department_id = d.id
      ORDER BY t.id DESC
      LIMIT 10
    `).all();

    // 最近维护记录：最新 5 条
    const recentMaintenance = db.prepare(`
      SELECT m.id, m.asset_id, m.description, m.cost, m.maintenance_date, m.status, m.handler,
        a.asset_no, a.name as asset_name
      FROM maintenance_records m
        LEFT JOIN assets a ON m.asset_id = a.id
      ORDER BY m.id DESC
      LIMIT 5
    `).all();

    res.json({ code: 200, data: {
      totalAssets,
      inUseAssets: statusMap['IN_USE'] || 0,
      inStockAssets: statusMap['IN_STOCK'] || 0,
      maintainingAssets: statusMap['MAINTAINING'] || 0,
      scrappedAssets: statusMap['SCRAPPED'] || 0,
      monthAdded, monthMaintCost, expiringSoon, totalValue,
      statusStats: allStatus.map(s => ({ name: s, value: statusMap[s] || 0 })),
      categoryStats: categoryStats.map(c => ({ name: c.name, value: c.v })),
      deptStats: deptStats.map(d => ({ name: d.name, value: d.v })),
      recentTransactions,
      recentMaintenance
    }});
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

module.exports = router;
