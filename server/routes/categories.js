const express = require('express');
const router = express.Router();
const { requirePerm } = require('../lib/auth');

// 细粒度权限：分类管理需 'categories' 权限（管理员始终放行）
router.use(requirePerm('categories'));
const { getDb, buildUpdate, saveToRecycle } = require('../db/init');

// 获取所有分类（树形）
router.get('/', (req, res) => {
  try {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM categories ORDER BY parent_id IS NOT NULL, id').all();
    // 构建树形结构
    const map = {};
    const tree = [];
    rows.forEach(r => {
      map[r.id] = { ...r, children: [] };
    });
    rows.forEach(r => {
      if (r.parent_id && map[r.parent_id]) {
        map[r.parent_id].children.push(map[r.id]);
      } else if (!r.parent_id) {
        tree.push(map[r.id]);
      }
    });
    res.json({ code: 200, data: { list: rows, tree } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.post('/', (req, res) => {
  try {
    const db = getDb();
    const { name, parent_id, icon, remark } = req.body;
    if (!name) return res.status(400).json({ code: 400, message: '分类名称不能为空' });
    const result = db.prepare("INSERT INTO categories (name, parent_id, icon, remark, created_at, updated_at) VALUES (?, ?, ?, ?, datetime('now','+8 hours'), datetime('now','+8 hours'))")
      .run(name, parent_id || null, icon || 'Monitor', remark || '');
    res.json({ code: 200, message: '新增成功', data: { id: result.lastInsertRowid } });
  } catch (err) {
    if (err.message.includes('UNIQUE')) return res.status(400).json({ code: 400, message: '分类名称已存在' });
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.put('/:id', (req, res) => {
  try {
    const db = getDb();
    const allowed = ['name','parent_id','icon','remark'];
    const { sql, params } = buildUpdate('categories', allowed, req.params.id, req.body);
    db.prepare(sql).run(...params);
    res.json({ code: 200, message: '更新成功' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const db = getDb();
    const childCount = db.prepare('SELECT COUNT(*) as c FROM categories WHERE parent_id=?').get(req.params.id).c;
    if (childCount > 0) return res.status(400).json({ code: 400, message: '该分类下有子分类，无法删除' });
    const assetCount = db.prepare('SELECT COUNT(*) as c FROM assets WHERE category_id=?').get(req.params.id).c;
    if (assetCount > 0) return res.status(400).json({ code: 400, message: `该分类下还有 ${assetCount} 个资产，无法删除` });
    saveToRecycle('categories', req.params.id, req.body);
    db.prepare('DELETE FROM categories WHERE id=?').run(req.params.id);
    res.json({ code: 200, message: '删除成功，已移入回收站' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 导出分类（CSV）
router.get('/export/csv', (req, res) => {
  try {
    const db = getDb();
    const list = db.prepare("SELECT c1.name, c1.remark, c2.name as parent_name FROM categories c1 LEFT JOIN categories c2 ON c1.parent_id=c2.id ORDER BY c1.parent_id IS NOT NULL, c1.id").all();
    const header = '分类名称,说明,上级分类';
    const rows = list.map(r => `"${r.name}","${(r.remark||'').replace(/"/g,'""')}","${r.parent_name||''}"`).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=categories-export.csv');
    res.send('\uFEFF' + header + '\n' + rows);
  } catch (err) { res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' }); }
});

// 分类导入模板（CSV）
router.get('/template', (req, res) => {
  const header = '分类名称,上级分类ID,说明';
  const sample = '新分类甲,,一级分类';
  const sample2 = '子分类A,1,属于分类甲的二级分类';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename=categories-import-template.csv');
  res.send('\uFEFF' + header + '\n' + sample + '\n' + sample2 + '\n\n# 上级分类ID留空表示一级分类，填写ID表示子分类');
});

// CSV 批量导入分类
router.post('/batch-import-csv', (req, res) => {
  try {
    const db = getDb();
    const { csv } = req.body;
    if (!csv || !csv.trim()) return res.status(400).json({ code: 400, message: 'CSV 内容不能为空' });
    const lines = csv.trim().split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
    if (lines.length < 2) return res.status(400).json({ code: 400, message: '至少需要表头和一行数据' });
    const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    let imported = 0, errors = [];
    const tx = db.transaction(() => {
      for (let i = 0; i < lines.length - 1; i++) {
        const vals = lines[i+1].split(',').map(v => v.trim().replace(/^"|"$/g, ''));
        const row = {}; header.forEach((h, idx) => { row[h] = vals[idx] || ''; });
        if (!row['分类名称']) { errors.push(`第${i+2}行: 名称不能为空`); continue; }
        try {
          db.prepare("INSERT INTO categories (name, parent_id, remark, created_at, updated_at) VALUES (?,?,?,datetime('now','+8 hours'),datetime('now','+8 hours'))")
            .run(row['分类名称'], row['上级分类ID'] ? Number(row['上级分类ID']) : null, row['说明']||'');
          imported++;
        } catch(e) { errors.push(`第${i+2}行(${row['分类名称']}): ${e.message}`); }
      }
    });
    tx();
    res.json({ code: 200, message: `成功导入 ${imported} 条，失败 ${errors.length} 条`, data: { imported, failed: errors.length, errors: errors.slice(0,10) } });
  } catch (err) { res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' }); }
});

module.exports = router;
