const express = require('express');
const router = express.Router();
const { requirePerm } = require('../lib/auth');

// 细粒度权限：回收站需 'recycle' 权限（管理员始终放行）
router.use(requirePerm('recycle'));
const { getDb, buildUpdate } = require('../db/init');

// 获取回收站列表
router.get('/', (req, res) => {
  try {
    const db = getDb();
    const { table, page = 1, pageSize = 50 } = req.query;
    const offset = (page - 1) * pageSize;
    let where = '', params = [];
    if (table) { where = 'WHERE table_name=?'; params.push(table); }
    const total = db.prepare(`SELECT COUNT(*) as c FROM recycle_bin ${where}`).get(...params).c;
    const list = db.prepare(`
      SELECT r.*, u.name as deleted_user_name
      FROM recycle_bin r
      LEFT JOIN users u ON r.deleted_by = u.id
      ${where}
      ORDER BY r.id DESC LIMIT ? OFFSET ?
    `).all(...params, Number(pageSize), Number(offset));
    res.json({ code: 200, data: { list, total, page: Number(page), pageSize: Number(pageSize) } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 还原记录
router.post('/:id/restore', (req, res) => {
  try {
    const db = getDb();
    const item = db.prepare('SELECT * FROM recycle_bin WHERE id=? AND restored_at IS NULL').get(req.params.id);
    if (!item) return res.status(404).json({ code: 404, message: '记录不存在或已还原' });

    const data = JSON.parse(item.record_data);
    const table = item.table_name;
    const recordId = item.record_id;
    const { user_id } = req.body;

    // 资产为软删除：原行仍存在，直接 UPDATE 还原（恢复原始 status，清除 deleted_at）
    if (table === 'assets') {
      const existing = db.prepare('SELECT id FROM assets WHERE id=?').get(recordId);
      if (!existing) {
        // 极端情况：软删除行被外部移除，按快照重建
        const keys = Object.keys(data);
        const vals = Object.values(data);
        const placeholders = keys.map(() => '?').join(',');
        db.prepare(`INSERT INTO assets (${keys.join(',')}) VALUES (${placeholders})`).run(...vals);
      } else {
        const status = (data.status && data.status !== 'SCRAPPED') ? data.status : 'IN_STOCK';
        db.prepare('UPDATE assets SET deleted_at=NULL, status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(status, recordId);
      }
      db.prepare('UPDATE recycle_bin SET restored_at=CURRENT_TIMESTAMP, restored_by=? WHERE id=?').run(user_id || null, req.params.id);
      res.json({ code: 200, message: `已还原「${data.asset_no || recordId}」`, data: { recordId, table } });
      return;
    }

    // 通用路径（硬删除表）
    const existing = db.prepare(`SELECT id FROM "${table}" WHERE id=?`).get(recordId);
    if (existing) return res.status(400).json({ code: 400, message: '原记录已存在，无法还原' });

    // 构建 INSERT 语句
    const keys = Object.keys(data);
    const vals = Object.values(data);
    const placeholders = keys.map(() => '?').join(',');
    db.prepare(`INSERT INTO "${table}" (${keys.join(',')}) VALUES (${placeholders})`).run(...vals);

    // 标记已还原
    db.prepare('UPDATE recycle_bin SET restored_at=CURRENT_TIMESTAMP, restored_by=? WHERE id=?').run(user_id || null, req.params.id);

    res.json({ code: 200, message: `已还原「${data.name || data.asset_no || recordId}」`, data: { recordId, table } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 清空回收站
router.delete('/', (req, res) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM recycle_bin').run();
    res.json({ code: 200, message: '回收站已清空' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 获取可回收的表列表
router.get('/tables', (req, res) => {
  try {
    const db = getDb();
    const list = db.prepare('SELECT table_name, COUNT(*) as count FROM recycle_bin WHERE restored_at IS NULL GROUP BY table_name ORDER BY count DESC').all();
    res.json({ code: 200, data: { list } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

module.exports = router;
