const express = require('express');
const router = express.Router();
const { requirePerm } = require('../lib/auth');

// 细粒度权限：部门管理需 'departments' 权限（管理员始终放行）
router.use(requirePerm('departments'));
const { getDb, buildUpdate, saveToRecycle } = require('../db/init');

router.get('/', (req, res) => {
  try {
    const db = getDb();
    const rows = db.prepare(`SELECT d.*, (SELECT COUNT(*) FROM users WHERE department_id=d.id AND is_active=1) as user_count FROM departments d ORDER BY d.id`).all();
    res.json({ code: 200, data: { list: rows } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.post('/', (req, res) => {
  try {
    const db = getDb();
    const { name, code, remark } = req.body;
    if (!name) return res.status(400).json({ code: 400, message: '部门名称不能为空' });
    const result = db.prepare("INSERT INTO departments (name, code, remark, created_at, updated_at) VALUES (?, ?, ?, datetime('now','+8 hours'), datetime('now','+8 hours'))").run(name, code || '', remark || '');
    res.json({ code: 200, message: '新增成功', data: { id: result.lastInsertRowid } });
  } catch (err) {
    if (err.message.includes('UNIQUE')) return res.status(400).json({ code: 400, message: '部门名称或编码已存在' });
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.put('/:id', (req, res) => {
  try {
    const db = getDb();
    const allowed = ['name','code','remark'];
    const { sql, params } = buildUpdate('departments', allowed, req.params.id, req.body);
    db.prepare(sql).run(...params);
    res.json({ code: 200, message: '更新成功' });
  } catch (err) {
    if (err.message.includes('UNIQUE')) return res.status(400).json({ code: 400, message: '部门名称或编码已存在' });
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const db = getDb();
    const userCount = db.prepare('SELECT COUNT(*) as c FROM users WHERE department_id=?').get(req.params.id).c;
    if (userCount > 0) return res.status(400).json({ code: 400, message: `该部门下还有 ${userCount} 名员工，无法删除` });
    saveToRecycle('departments', req.params.id, req.body);
    db.prepare('DELETE FROM departments WHERE id=?').run(req.params.id);
    res.json({ code: 200, message: '删除成功，已移入回收站' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

module.exports = router;
