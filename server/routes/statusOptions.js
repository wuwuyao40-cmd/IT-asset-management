const express = require('express');
const router = express.Router();
const { requireAuth, requirePerm } = require('../lib/auth');

// 状态选项是只读参考数据，对全体登录用户开放（普通用户筛选资产时需要）；
// 新增/编辑/删除仍要求 'status' 管理权限（管理员始终放行）
const { getDb } = require('../db/init');

// 获取所有状态选项（按 sort_order 排序）
router.get('/', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const list = db.prepare('SELECT * FROM status_options ORDER BY sort_order ASC, id ASC').all();
    res.json({ code: 200, data: { list } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 新增状态（仅管理员）
router.post('/', requirePerm('status'), (req, res) => {
  try {
    const db = getDb();
    const { value, label, color } = req.body;
    // 去除首尾与中间空格，避免手滑带入空格导致校验失败
    const v = (value || '').toString().trim().replace(/\s+/g, '');
    if (!v) return res.status(400).json({ code: 400, message: '状态值不能为空' });
    if (!/^[A-Za-z0-9_一-龥-]+$/.test(v)) return res.status(400).json({ code: 400, message: '状态值只能包含字母、数字、下划线、中文或连字符' });
    if (!label) return res.status(400).json({ code: 400, message: '状态名称不能为空' });
    const exist = db.prepare('SELECT id FROM status_options WHERE value=?').get(v);
    if (exist) return res.status(400).json({ code: 400, message: '状态值已存在' });
    const maxSort = db.prepare('SELECT COALESCE(MAX(sort_order),0) as m FROM status_options').get().m;
    const result = db.prepare("INSERT INTO status_options (value,label,color,sort_order,is_system,created_at) VALUES (?,?,?,?,0,datetime('now','+8 hours'))")
      .run(v, label, color || 'info', maxSort + 1);
    res.json({ code: 200, message: '状态已添加', data: { id: result.lastInsertRowid } });
  } catch (err) {
    if (err.message.includes('UNIQUE')) return res.status(400).json({ code: 400, message: '状态值已存在' });
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 编辑状态（修改名称与颜色；状态值保持锁定，避免影响已有资产引用）
router.put('/:id', requirePerm('status'), (req, res) => {
  try {
    const db = getDb();
    const opt = db.prepare('SELECT * FROM status_options WHERE id=?').get(req.params.id);
    if (!opt) return res.status(404).json({ code: 404, message: '状态不存在' });
    const { label, color } = req.body;
    if (!label) return res.status(400).json({ code: 400, message: '状态名称不能为空' });
    db.prepare('UPDATE status_options SET label=?, color=? WHERE id=?')
      .run(label, color || opt.color, req.params.id);
    res.json({ code: 200, message: '状态已更新' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 删除状态（系统内置不可删；被资产占用不可删）
router.delete('/:id', requirePerm('status'), (req, res) => {
  try {
    const db = getDb();
    const opt = db.prepare('SELECT * FROM status_options WHERE id=?').get(req.params.id);
    if (!opt) return res.status(404).json({ code: 404, message: '状态不存在' });
    if (opt.is_system) return res.status(400).json({ code: 400, message: '系统内置状态不可删除' });
    const used = db.prepare('SELECT COUNT(*) as c FROM assets WHERE status=? AND deleted_at IS NULL').get(opt.value).c;
    if (used > 0) return res.status(400).json({ code: 400, message: `该状态正在被 ${used} 个资产使用，无法删除` });
    db.prepare('DELETE FROM status_options WHERE id=?').run(req.params.id);
    res.json({ code: 200, message: '状态已删除' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

module.exports = router;
