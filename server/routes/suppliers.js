const express = require('express');
const router = express.Router();
const { requirePerm } = require('../lib/auth');

// 细粒度权限：供应商管理需 'suppliers' 权限（管理员始终放行）
router.use(requirePerm('suppliers'));
const { getDb, buildUpdate, saveToRecycle } = require('../db/init');

router.get('/', (req, res) => {
  try {
    const db = getDb();
    const { keyword, page = 1, pageSize = 100 } = req.query;
    const offset = (page - 1) * pageSize;
    let where = '', params = [];
    if (keyword) {
      where = 'WHERE name LIKE ? OR contact_person LIKE ? OR phone LIKE ?';
      params = [`%${keyword}%`, `%${keyword}%`, `%${keyword}%`];
    }
    const total = db.prepare(`SELECT COUNT(*) as c FROM suppliers ${where}`).get(...params).c;
    const list = db.prepare(`SELECT * FROM suppliers ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, Number(pageSize), Number(offset));
    res.json({ code: 200, data: { list, total, page: Number(page), pageSize: Number(pageSize) } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.post('/', (req, res) => {
  try {
    const db = getDb();
    const { name, contact_person, phone, address, remark } = req.body;
    if (!name) return res.status(400).json({ code: 400, message: '供应商名称不能为空' });
    const result = db.prepare("INSERT INTO suppliers (name, contact_person, phone, address, remark, created_at, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now','+8 hours'), datetime('now','+8 hours'))")
      .run(name, contact_person || '', phone || '', address || '', remark || '');
    res.json({ code: 200, message: '新增成功', data: { id: result.lastInsertRowid } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.put('/:id', (req, res) => {
  try {
    const db = getDb();
    const allowed = ['name','contact_person','phone','address','remark'];
    const { sql, params } = buildUpdate('suppliers', allowed, req.params.id, req.body);
    db.prepare(sql).run(...params);
    res.json({ code: 200, message: '更新成功' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const db = getDb();
    const assetCount = db.prepare('SELECT COUNT(*) as c FROM assets WHERE supplier_id=?').get(req.params.id).c;
    if (assetCount > 0) return res.status(400).json({ code: 400, message: `该供应商下有 ${assetCount} 个资产，无法删除` });
    saveToRecycle('suppliers', req.params.id, req.body);
    db.prepare('DELETE FROM suppliers WHERE id=?').run(req.params.id);
    res.json({ code: 200, message: '删除成功，已移入回收站' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

module.exports = router;
