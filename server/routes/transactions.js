const express = require('express');
const router = express.Router();
const { requirePerm } = require('../lib/auth');
const { getDb, saveToRecycle } = require('../db/init');

// 获取流水列表
router.get('/', requirePerm('transactions'), (req, res) => {
  try {
    const db = getDb();
    const { asset_id, keyword, type, page = 1, pageSize = 50 } = req.query;
    const offset = (page - 1) * pageSize;
    let where = [], params = [];
    if (asset_id) { where.push('t.asset_id = ?'); params.push(asset_id); }
    if (keyword) {
      // also match the user on the transaction so departed users' returned assets remain searchable
      where.push('(a.asset_no LIKE ? OR a.name LIKE ? OR u.name LIKE ?)');
      params.push('%' + keyword + '%', '%' + keyword + '%', '%' + keyword + '%');
    }
    if (type) { where.push('t.type = ?'); params.push(type); }
    const whereSQL = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const joinSQL = 'FROM asset_transactions t LEFT JOIN assets a ON t.asset_id = a.id LEFT JOIN users u ON t.user_id = u.id';
    const total = db.prepare(`SELECT COUNT(*) as c ${joinSQL} ${whereSQL}`).get(...params).c;
    const list = db.prepare(`
      SELECT t.*, a.name as asset_name, a.asset_no,
        u.name as user_name, d.name as department_name
      FROM asset_transactions t
      LEFT JOIN assets a ON t.asset_id = a.id
      LEFT JOIN users u ON t.user_id = u.id
      LEFT JOIN departments d ON t.department_id = d.id
      ${whereSQL} ORDER BY t.id DESC LIMIT ? OFFSET ?
    `).all(...params, Number(pageSize), Number(offset));
    res.json({ code: 200, data: { list, total, page: Number(page), pageSize: Number(pageSize) } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 出库/领用
router.post('/checkout', requirePerm('checkout'), (req, res) => {
  try {
    const db = getDb();
    const { asset_id, user_id, operator_name, expected_return_date, remark } = req.body;
    if (!asset_id || !user_id) return res.status(400).json({ code: 400, message: '资产ID和使用人不能为空' });

    const asset = db.prepare('SELECT * FROM assets WHERE id=?').get(asset_id);
    if (!asset) return res.status(404).json({ code: 404, message: '资产不存在' });
    if (asset.status === 'SCRAPPED') return res.status(400).json({ code: 400, message: '报废资产不可出库' });
    if (asset.status === 'MAINTAINING') return res.status(400).json({ code: 400, message: '维修中资产不可出库' });
    if (asset.status === 'IN_USE') return res.status(400).json({ code: 400, message: '资产已被领用，请先归还' });

    const user = db.prepare('SELECT * FROM users WHERE id=?').get(user_id);
    if (!user) return res.status(404).json({ code: 404, message: '使用人不存在' });
    // 离职/禁用人员不可领用（合并离职管理需求：出库选人已过滤，此处为硬校验兜底）
    if (user.status === 'departed') return res.status(400).json({ code: 400, message: '该人员已离职，不可领用设备' });
    if (user.is_active !== 1) return res.status(400).json({ code: 400, message: '该人员账号已禁用，不可领用设备' });

    // 记录流水：操作人一律以登录管理员真名落库（后台鉴权对象 req.user 权威），并补写 operator_id 便于追溯
    const opName = (req.user && req.user.name) || operator_name || '管理员';
    const opId = (req.user && req.user.uid) || null;

    // ★ 配件联动：名下未删除配件（已报废除外）随主机一并出库——状态/使用人与主机一致，各留一条联动流水
    const children = db.prepare("SELECT id FROM assets WHERE parent_id=? AND deleted_at IS NULL AND status <> 'SCRAPPED'").all(asset_id);

    const tx = db.transaction(() => {
      // 更新资产状态
      db.prepare("UPDATE assets SET status='IN_USE', current_user_id=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .run(user_id, asset_id);
      const result = db.prepare(`INSERT INTO asset_transactions
        (asset_id, type, user_id, operator_name, operator_id, department_id, expected_return_date, remark, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now','+8 hours'))`)
        .run(asset_id, 'CHECK_OUT', user_id, opName, opId,
          user.department_id, expected_return_date || null, remark || '领用出库');
      for (const ch of children) {
        db.prepare("UPDATE assets SET status='IN_USE', current_user_id=?, updated_at=CURRENT_TIMESTAMP WHERE id=?").run(user_id, ch.id);
        db.prepare(`INSERT INTO asset_transactions
          (asset_id, type, user_id, operator_name, operator_id, department_id, expected_return_date, remark, created_at)
          VALUES (?, 'CHECK_OUT', ?, ?, ?, ?, ?, ?, datetime('now','+8 hours'))`)
          .run(ch.id, user_id, opName, opId, user.department_id, expected_return_date || null,
            `随主机 ${asset.asset_no} 联动出库`);
      }
      return result;
    });
    const result = tx();

    res.json({ code: 200, message: '出库成功', data: { id: result.lastInsertRowid } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 归还入库
router.post('/return', requirePerm('return'), (req, res) => {
  try {
    const db = getDb();
    const { asset_id, trans_status, remark } = req.body;
    if (!asset_id) return res.status(400).json({ code: 400, message: '资产ID不能为空' });

    const asset = db.prepare('SELECT * FROM assets WHERE id=?').get(asset_id);
    if (!asset) return res.status(404).json({ code: 404, message: '资产不存在' });
    if (asset.status !== 'IN_USE') return res.status(400).json({ code: 400, message: '资产当前非领用状态，无需归还' });

    const oldUserId = asset.current_user_id;
    const user = oldUserId ? db.prepare('SELECT * FROM users WHERE id=?').get(oldUserId) : null;

    // 记录流水：操作人一律以登录管理员真名落库，并补写 operator_id
    const opName = (req.user && req.user.name) || '管理员';
    const opId = (req.user && req.user.uid) || null;

    // ★ 配件联动：名下未删除配件（已报废除外）随主机一并归还——状态回库、使用人清空，各留一条联动流水
    const children = db.prepare("SELECT id FROM assets WHERE parent_id=? AND deleted_at IS NULL AND status <> 'SCRAPPED'").all(asset_id);

    const tx = db.transaction(() => {
      db.prepare("UPDATE assets SET status='IN_STOCK', current_user_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .run(asset_id);
      const result = db.prepare(`INSERT INTO asset_transactions
        (asset_id, type, user_id, operator_name, operator_id, department_id, trans_status, remark, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now','+8 hours'))`)
        .run(asset_id, 'RETURN', oldUserId, opName, opId, user?.department_id || null,
          trans_status || 'NORMAL', remark || '归还入库');
      for (const ch of children) {
        db.prepare("UPDATE assets SET status='IN_STOCK', current_user_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?").run(ch.id);
        db.prepare(`INSERT INTO asset_transactions
          (asset_id, type, user_id, operator_name, operator_id, department_id, trans_status, remark, created_at)
          VALUES (?, 'RETURN', ?, ?, ?, ?, ?, ?, datetime('now','+8 hours'))`)
          .run(ch.id, oldUserId, opName, opId, user?.department_id || null, trans_status || 'NORMAL',
            `随主机 ${asset.asset_no} 联动归还`);
      }
      return result;
    });
    const result = tx();

    res.json({ code: 200, message: '归还成功', data: { id: result.lastInsertRowid } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 报废出库
router.post('/scrap', requirePerm('asset_write'), (req, res) => {
  try {
    const db = getDb();
    const { asset_id, remark } = req.body;
    if (!asset_id) return res.status(400).json({ code: 400, message: '资产ID不能为空' });

    const asset = db.prepare('SELECT * FROM assets WHERE id=?').get(asset_id);
    if (!asset) return res.status(404).json({ code: 404, message: '资产不存在' });
    if (asset.status === 'SCRAPPED') return res.status(400).json({ code: 400, message: '资产已报废' });

    const oldUserId = asset.current_user_id;

    // 记录流水：操作人一律以登录管理员真名落库，并补写 operator_id
    const opName = (req.user && req.user.name) || '管理员';
    const opId = (req.user && req.user.uid) || null;

    // ★ 配件联动：名下未删除配件随主机一并报废（状态/使用人与主机一致），各留一条联动流水
    const children = db.prepare("SELECT id FROM assets WHERE parent_id=? AND deleted_at IS NULL AND status <> 'SCRAPPED'").all(asset_id);

    const tx = db.transaction(() => {
      db.prepare("UPDATE assets SET status='SCRAPPED', current_user_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .run(asset_id);
      db.prepare(`INSERT INTO asset_transactions
        (asset_id, type, user_id, operator_name, operator_id, remark, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now','+8 hours'))`)
        .run(asset_id, 'SCRAP', oldUserId, opName, opId, remark || '报废处理');
      for (const ch of children) {
        db.prepare("UPDATE assets SET status='SCRAPPED', current_user_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?").run(ch.id);
        db.prepare(`INSERT INTO asset_transactions
          (asset_id, type, user_id, operator_name, operator_id, remark, created_at) VALUES (?, 'SCRAP', ?, ?, ?, ?, datetime('now','+8 hours'))`)
          .run(ch.id, oldUserId, opName, opId, `随主机 ${asset.asset_no} 联动报废`);
      }
    });
    tx();

    res.json({ code: 200, message: '报废成功' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 品牌型号
router.get('/brand-models', requirePerm('brand_models'), (req, res) => {
  try {
    const db = getDb();
    const { category_id } = req.query;
    let rows;
    if (category_id) {
      rows = db.prepare('SELECT * FROM brand_models WHERE category_id=? ORDER BY brand').all(category_id);
    } else {
      rows = db.prepare('SELECT bm.*, c.name as category_name FROM brand_models bm LEFT JOIN categories c ON bm.category_id=c.id ORDER BY bm.brand').all();
    }
    res.json({ code: 200, data: { list: rows } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.post('/brand-models', requirePerm('brand_models'), (req, res) => {
  try {
    const db = getDb();
    const { brand, model, category_id, remark } = req.body;
    if (!brand || !model) return res.status(400).json({ code: 400, message: '品牌和型号不能为空' });
    const result = db.prepare("INSERT INTO brand_models (brand, model, category_id, remark, created_at) VALUES (?, ?, ?, ?, datetime('now','+8 hours'))")
      .run(brand, model, category_id || null, remark || '');
    res.json({ code: 200, message: '新增成功', data: { id: result.lastInsertRowid } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.delete('/brand-models/:id', requirePerm('brand_models'), (req, res) => {
  try {
    const db = getDb();
    const ct = db.prepare('SELECT COUNT(*) as c FROM assets WHERE brand_model_id=? AND deleted_at IS NULL').get(req.params.id).c;
    if (ct > 0) return res.status(400).json({ code: 400, message: `有 ${ct} 个资产使用此型号，无法删除` });
    saveToRecycle('brand_models', req.params.id, req.body);
    db.prepare('DELETE FROM brand_models WHERE id=?').run(req.params.id);
    res.json({ code: 200, message: '删除成功，已移入回收站' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

module.exports = router;
