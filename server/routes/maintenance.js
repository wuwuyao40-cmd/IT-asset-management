const express = require('express');
const router = express.Router();
const { requirePerm } = require('../lib/auth');

// 细粒度权限：维护记录需 'maintenance' 权限（管理员始终放行）
router.use(requirePerm('maintenance'));
const { getDb, buildUpdate, saveToRecycle } = require('../db/init');

router.get('/', (req, res) => {
  try {
    const db = getDb();
    const { asset_id, page = 1, pageSize = 20 } = req.query;
    const offset = (page - 1) * pageSize;
    let where = '', params = [];
    if (asset_id) { where = 'WHERE m.asset_id = ?'; params.push(asset_id); }
    const total = db.prepare(`SELECT COUNT(*) as c FROM maintenance_records m ${where}`).get(...params).c;
    const list = db.prepare(`
      SELECT m.*, a.name as asset_name, a.asset_no
      FROM maintenance_records m LEFT JOIN assets a ON m.asset_id = a.id
      ${where} ORDER BY m.maintenance_date DESC LIMIT ? OFFSET ?
    `).all(...params, Number(pageSize), Number(offset));
    res.json({ code: 200, data: { list, total, page: Number(page), pageSize: Number(pageSize) } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.post('/', (req, res) => {
  try {
    const db = getDb();
    const { asset_id, description, cost, maintenance_date, status, handler, notes } = req.body;
    if (!asset_id || !description) return res.status(400).json({ code: 400, message: '资产ID和维修描述不能为空' });
    const result = db.prepare("INSERT INTO maintenance_records (asset_id, description, cost, maintenance_date, status, handler, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now','+8 hours'), datetime('now','+8 hours'))")
      .run(asset_id, description, cost || 0, maintenance_date || new Date().toISOString().split('T')[0], status || 'completed', handler || '', notes || '');
    // 自动将资产状态改为维修中
    db.prepare("UPDATE assets SET status='MAINTAINING', updated_at=CURRENT_TIMESTAMP WHERE id=? AND status NOT IN ('SCRAPPED')").run(asset_id);
    // ★ 配件联动：名下未删除配件（已报废除外）随主机进入维修中，各留一条联动流水
    const host = db.prepare('SELECT asset_no FROM assets WHERE id=?').get(asset_id);
    const children = db.prepare("SELECT id FROM assets WHERE parent_id=? AND deleted_at IS NULL AND status <> 'SCRAPPED'").all(asset_id);
    for (const ch of children) {
      db.prepare("UPDATE assets SET status='MAINTAINING', updated_at=CURRENT_TIMESTAMP WHERE id=?").run(ch.id);
      db.prepare("INSERT INTO asset_transactions (asset_id, type, operator_name, remark, created_at) VALUES (?, 'EDIT', ?, ?, datetime('now','+8 hours'))")
        .run(ch.id, req.user?.name || '管理员', `随主机 ${host ? host.asset_no : asset_id} 联动进入维修`);
    }
    res.json({ code: 200, message: '新增成功', data: { id: result.lastInsertRowid } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.put('/:id', (req, res) => {
  try {
    const db = getDb();
    const allowed = ['description','cost','maintenance_date','status','handler','notes'];
    const { sql, params } = buildUpdate('maintenance_records', allowed, req.params.id, req.body);
    db.prepare(sql).run(...params);
    res.json({ code: 200, message: '更新成功' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const db = getDb();
    saveToRecycle('maintenance_records', req.params.id, req.body);
    db.prepare('DELETE FROM maintenance_records WHERE id=?').run(req.params.id);
    res.json({ code: 200, message: '删除成功，已移入回收站' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

module.exports = router;
