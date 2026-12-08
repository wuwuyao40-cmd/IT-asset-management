const express = require('express');
const router = express.Router();
const { requireAuth, requirePerm } = require('../lib/auth');

// 资产读接口(GET)对全体登录用户开放：普通用户据此查看「我的资产」与「资产查询」(只读搜索)
// 写接口按权限细分：入库(checkin)/增删改(asset_write)/导入(asset_import)/导出(asset_export)
const { getDb, buildUpdate, saveToRecycle, getStatusLabel } = require('../db/init');

// 获取资产列表（支持分页、搜索、筛选）
router.get('/', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const { page = 1, pageSize = 10, keyword, status, category_id, department_id, supplier_id, expiring, user_scope, show_deleted, parent_id, bound } = req.query;
    const offset = (page - 1) * pageSize;

    let where = [];
    let params = [];

    // 默认只显示未删除的资产
    if (show_deleted !== '1') {
      where.push('a.deleted_at IS NULL');
    }

    if (keyword) {
      // 关键词同时匹配：资产名称 / 编号 / 序列号 / 使用人姓名（普通用户可按人名查资产挂在谁名下）
      where.push('(a.name LIKE ? OR a.asset_no LIKE ? OR a.sn LIKE ? OR u.name LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    if (status) { where.push('a.status = ?'); params.push(status); }
    if (category_id) { where.push('a.category_id = ?'); params.push(category_id); }
    if (supplier_id) { where.push('a.supplier_id = ?'); params.push(supplier_id); }
    if (department_id) { where.push('u.department_id = ?'); params.push(department_id); }
    if (expiring === '1') {
      where.push("a.warranty_expire IS NOT NULL AND a.warranty_expire != '' AND a.warranty_expire BETWEEN date('now') AND date('now', '+30 days')");
    }
    // 按使用人筛选（前端可传入 user_scope）
    if (user_scope) {
      where.push('a.current_user_id = ?');
      params.push(Number(user_scope));
    }
    // 按所属主机筛选（按父查子：parent_id=主机id → 该主机下所有配件）
    if (parent_id) {
      where.push('a.parent_id = ?');
      params.push(Number(parent_id));
    }
    // 绑定关系筛选：bound=1 仅已绑定；bound=0 仅未绑定
    if (bound === '1') {
      where.push('a.parent_id IS NOT NULL');
    } else if (bound === '0') {
      where.push('a.parent_id IS NULL');
    }

    const whereSQL = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const total = db.prepare(`SELECT COUNT(*) as c FROM assets a LEFT JOIN users u ON a.current_user_id = u.id ${whereSQL}`).get(...params).c;

    const list = db.prepare(`
      SELECT a.*,
        c.name as category_name,
        bm.brand, bm.model,
        s.name as supplier_name,
        u.name as current_user_name,
        u.department_id,
        d.name as department_name,
        p.asset_no as parent_asset_no,
        p.name as parent_name,
        (SELECT type FROM asset_transactions WHERE asset_id = a.id ORDER BY id DESC LIMIT 1) as last_tx_type
      FROM assets a
      LEFT JOIN categories c ON a.category_id = c.id
      LEFT JOIN brand_models bm ON a.brand_model_id = bm.id
      LEFT JOIN suppliers s ON a.supplier_id = s.id
      LEFT JOIN users u ON a.current_user_id = u.id
      LEFT JOIN departments d ON u.department_id = d.id
      LEFT JOIN assets p ON a.parent_id = p.id
      ${whereSQL}
      ORDER BY a.updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, Number(pageSize), Number(offset));

    res.json({ code: 200, data: { list, total, page: Number(page), pageSize: Number(pageSize) } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 导出资产（CSV）
router.get('/export/csv', requirePerm('asset_export'), (req, res) => {
  try {
    const db = getDb();
    const list = db.prepare(`SELECT a.asset_no, a.name, a.sn, a.status, a.purchase_date, a.purchase_price, a.warranty_expire, a.location, a.remark, c.name as category_name, bm.brand, bm.model, s.name as supplier_name, u.name as current_user_name FROM assets a LEFT JOIN categories c ON a.category_id=c.id LEFT JOIN brand_models bm ON a.brand_model_id=bm.id LEFT JOIN suppliers s ON a.supplier_id=s.id LEFT JOIN users u ON a.current_user_id=u.id WHERE a.deleted_at IS NULL ORDER BY a.id`).all();
    const header = '资产编号,资产名称,序列号,状态,购入日期,购入价格,保修到期,位置,备注,分类,品牌,型号,供应商,使用人';
    const rows = list.map(r => `"${r.asset_no}","${r.name}","${r.sn||''}","${r.status}","${r.purchase_date||''}","${r.purchase_price}","${r.warranty_expire||''}","${r.location||''}","${(r.remark||'').replace(/"/g,'""')}","${r.category_name||''}","${r.brand||''}","${r.model||''}","${r.supplier_name||''}","${r.current_user_name||''}"`).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=assets-export.csv');
    res.send('\uFEFF' + header + '\n' + rows);
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 下载导入模板（CSV）
router.get('/template', requireAuth, (req, res) => {
  const header = '资产编号,资产名称,分类ID,品牌型号ID,供应商ID,序列号,状态,购入日期,购入价格,保修到期,位置,使用人ID,备注';
  const sample = 'IT-2026-07-0100,示例笔记本,7,1,1,SN2026001,IN_STOCK,2026-07-01,8999,2029-07-01,A栋仓库,,导入示例';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename=assets-import-template.csv');
  res.send('\uFEFF' + header + '\n' + sample + '\n\n# 状态为「状态管理」中配置的状态 value（如 IN_STOCK / IDLE），可由管理员自定义增删\n# 分类ID/品牌型号ID/供应商ID/使用人ID 请参考对应管理页面中的ID');
});

// 获取单个资产详情
router.get('/:id', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const asset = db.prepare(`
      SELECT a.*,
        c.name as category_name, c.parent_id as category_parent_id,
        bm.brand, bm.model,
        s.name as supplier_name, s.contact_person as supplier_contact,
        u.name as current_user_name, u.email as current_user_email, u.phone as current_user_phone,
        u.department_id, d.name as department_name
      FROM assets a
      LEFT JOIN categories c ON a.category_id = c.id
      LEFT JOIN brand_models bm ON a.brand_model_id = bm.id
      LEFT JOIN suppliers s ON a.supplier_id = s.id
      LEFT JOIN users u ON a.current_user_id = u.id
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE a.id = ?
    `).get(req.params.id);

    if (!asset) return res.status(404).json({ code: 404, message: '资产不存在' });

    // 获取流水记录
    const transactions = db.prepare(`
      SELECT t.*, u.name as user_name, d.name as department_name
      FROM asset_transactions t
      LEFT JOIN users u ON t.user_id = u.id
      LEFT JOIN departments d ON t.department_id = d.id
      WHERE t.asset_id = ? ORDER BY t.id DESC
    `).all(req.params.id);

    // 获取维护记录
    const maintenance = db.prepare(`
      SELECT * FROM maintenance_records WHERE asset_id = ? ORDER BY maintenance_date DESC
    `).all(req.params.id);

    // 所属主机（按子查父）
    let parent = null;
    if (asset.parent_id) {
      parent = db.prepare(`
        SELECT a.id, a.asset_no, a.name, a.status, a.location,
          c.name as category_name
        FROM assets a
        LEFT JOIN categories c ON a.category_id = c.id
        WHERE a.id = ? AND a.deleted_at IS NULL
      `).get(asset.parent_id) || null;
    }

    // 名下配件（按父查子）
    const children = db.prepare(`
      SELECT a.id, a.asset_no, a.name, a.status, a.sn, a.location,
        c.name as category_name
      FROM assets a
      LEFT JOIN categories c ON a.category_id = c.id
      WHERE a.parent_id = ? AND a.deleted_at IS NULL
      ORDER BY a.id
    `).all(req.params.id);

    res.json({ code: 200, data: { ...asset, parent, children, transactions, maintenance_records: maintenance } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 新增资产（入库）
router.post('/', requirePerm('checkin'), (req, res) => {
  try {
    const db = getDb();
    const {
      asset_no, name, category_id, brand_model_id, supplier_id,
      sn, config_no, specs, purchase_date, purchase_price,
      warranty_expire, status, location, current_user_id, remark, config_detail
    } = req.body;

    if (!asset_no || !name) return res.status(400).json({ code: 400, message: '资产编号和名称不能为空' });

    const result = db.prepare(`INSERT INTO assets
      (asset_no, name, category_id, brand_model_id, supplier_id, sn, config_no, specs, purchase_date, purchase_price, warranty_expire, status, location, current_user_id, remark, config_detail, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','+8 hours'), datetime('now','+8 hours'))`)
      .run(asset_no, name, category_id || null, brand_model_id || null, supplier_id || null,
        sn || '', config_no || '', (typeof specs === 'string' ? specs : JSON.stringify(specs || {})), purchase_date || null,
        purchase_price || 0, warranty_expire || null, status || 'IN_STOCK',
        location || '', current_user_id || null, remark || '', config_detail || '');

    // 自动创建入库流水
    const finalStatus = status || 'IN_STOCK';
    db.prepare("INSERT INTO asset_transactions (asset_id, type, user_id, operator_name, department_id, remark, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now','+8 hours'))")
      .run(result.lastInsertRowid, 'CHECK_IN', current_user_id || null, '管理员',
        current_user_id ? db.prepare('SELECT department_id FROM users WHERE id=?').get(current_user_id)?.department_id : null,
        remark || '新采购入库');

    // 如果直接出库，生成出库流水
    if (finalStatus === 'IN_USE' && current_user_id) {
      const deptId = db.prepare('SELECT department_id FROM users WHERE id=?').get(current_user_id)?.department_id;
      db.prepare("INSERT INTO asset_transactions (asset_id, type, user_id, operator_name, department_id, remark, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now','+8 hours'))")
        .run(result.lastInsertRowid, 'CHECK_OUT', current_user_id, '管理员', deptId, '入库直接分配');
    }

    res.json({ code: 200, message: '入库成功', data: { id: result.lastInsertRowid } });
  } catch (err) {
    if (err.message.includes('UNIQUE')) return res.status(400).json({ code: 400, message: '资产编号已存在' });
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 更新资产
router.put('/:id', requirePerm('asset_write'), (req, res) => {
  try {
    const db = getDb();
    const oldAsset = db.prepare('SELECT * FROM assets WHERE id=?').get(req.params.id);
    if (!oldAsset) return res.status(404).json({ code: 404, message: '资产不存在' });

    const allowed = ['asset_no','name','category_id','brand_model_id','supplier_id','sn','config_no',
      'specs','purchase_date','purchase_price','warranty_expire','status','location','current_user_id','remark','config_detail'];
    const { sql, params } = buildUpdate('assets', allowed, req.params.id, req.body, { jsonFields: ['specs'] });
    db.prepare(sql).run(...params);

    // ★ 联动：主机 status/location/current_user_id 变更时，名下未删除配件自动同步（单向：仅主机 → 配件）
    // 仅级联本次实际变更的字段；归一化空使用人（null/''/0 视为未分配）
    const normUser = v => (v === undefined || v === null || v === '' || Number(v) === 0) ? null : Number(v);
    const statusChanged = req.body.status !== undefined && oldAsset.status !== req.body.status;
    const locChanged = 'location' in req.body && (oldAsset.location || '') !== (req.body.location || '');
    const userChanged = 'current_user_id' in req.body && normUser(oldAsset.current_user_id) !== normUser(req.body.current_user_id);
    if (statusChanged || locChanged || userChanged) {
      const children = db.prepare('SELECT id, asset_no FROM assets WHERE parent_id=? AND deleted_at IS NULL').all(req.params.id);
      if (children.length > 0) {
        const opUser = req.body.user_id || null;
        const opName = req.body.operator_name || '管理员';
        const opDept = opUser ? db.prepare('SELECT department_id FROM users WHERE id=?').get(opUser)?.department_id : null;
        const syncDesc = [];
        if (statusChanged) syncDesc.push(`状态→「${getStatusLabel(req.body.status)}」`);
        if (locChanged) syncDesc.push(`位置→「${req.body.location || '空'}」`);
        if (userChanged) {
          const nu = normUser(req.body.current_user_id);
          const nuRow = nu ? db.prepare('SELECT name FROM users WHERE id=?').get(nu) : null;
          syncDesc.push(`使用人→「${nuRow ? nuRow.name : '未分配'}」`);
        }
        const tx = db.transaction(() => {
          for (const ch of children) {
            const sets = [], ps = [];
            if (statusChanged) { sets.push('status=?'); ps.push(req.body.status); }
            if (locChanged) { sets.push('location=?'); ps.push(req.body.location || ''); }
            if (userChanged) { sets.push('current_user_id=?'); ps.push(normUser(req.body.current_user_id)); }
            db.prepare(`UPDATE assets SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL`).run(...ps, ch.id);
            db.prepare("INSERT INTO asset_transactions (asset_id, type, user_id, operator_name, department_id, remark, created_at) VALUES (?, 'EDIT', ?, ?, ?, ?, datetime('now','+8 hours'))")
              .run(ch.id, opUser, opName, opDept,
                `随主机 ${oldAsset.asset_no} 联动：${syncDesc.join('，')}`);
          }
        });
        tx();
      }
    }

    // 编辑留痕：自动计算变更详情
    const { user_id, operator_name } = req.body;
    if (user_id) {
      const deptId = db.prepare('SELECT department_id FROM users WHERE id=?').get(user_id)?.department_id;

      // 字段中文名映射
      const fieldLabel = {
        name: '名称', category_id: '分类', brand_model_id: '品牌型号', supplier_id: '供应商',
        sn: '序列号', specs: '规格', purchase_date: '购入日期', purchase_price: '购入价格',
        warranty_expire: '保修到期', status: '状态', location: '位置', current_user_id: '使用人',
        remark: '备注', config_detail: '配置详情', config_no: '配置编号', asset_no: '资产编号'
      };
      // 找出实际传入的 body 字段（排除 user_id/operator_name 等非资产字段）
      const assetKeys = allowed.filter(k => k in req.body);
      const changes = [];
      for (const key of assetKeys) {
        const oldVal = oldAsset[key];
        const newVal = req.body[key];
        if (String(oldVal ?? '') === String(newVal ?? '')) continue;

        const label = fieldLabel[key] || key;
        let oldDisplay = oldVal ?? '无';
        let newDisplay = newVal ?? '无';

        if (key === 'status') { oldDisplay = getStatusLabel(oldVal); newDisplay = getStatusLabel(newVal); }
        else if (key === 'current_user_id') {
          const oldUser = oldVal ? db.prepare('SELECT name FROM users WHERE id=?').get(oldVal) : null;
          const newUser = newVal ? db.prepare('SELECT name FROM users WHERE id=?').get(newVal) : null;
          oldDisplay = oldUser ? oldUser.name : '未分配';
          newDisplay = newUser ? newUser.name : '未分配';
        }
        else if (key === 'category_id') {
          const oldCat = oldVal ? db.prepare('SELECT name FROM categories WHERE id=?').get(oldVal) : null;
          const newCat = newVal ? db.prepare('SELECT name FROM categories WHERE id=?').get(newVal) : null;
          oldDisplay = oldCat?.name || '无';
          newDisplay = newCat?.name || '无';
        }
        else if (key === 'purchase_price') {
          oldDisplay = '¥' + Number(oldVal || 0);
          newDisplay = '¥' + Number(newVal || 0);
        }
        changes.push(`${label}: ${oldDisplay} → ${newDisplay}`);
      }

      const summary = changes.length > 0 ? '修改: ' + changes.join('；') : '编辑资产信息';
      db.prepare("INSERT INTO asset_transactions (asset_id, type, user_id, operator_name, department_id, remark, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now','+8 hours'))")
        .run(req.params.id, 'EDIT', user_id, operator_name || '管理员', deptId || null, summary);
    }

    res.json({ code: 200, message: '更新成功' });
  } catch (err) {
    if (err.message && err.message.includes('UNIQUE')) return res.status(400).json({ code: 400, message: '资产编号已存在' });
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// ★ 绑定配件到主机（子 → 父）
router.put('/:id/bind', requirePerm('asset_write'), (req, res) => {
  try {
    const db = getDb();
    const child = db.prepare('SELECT * FROM assets WHERE id=? AND deleted_at IS NULL').get(req.params.id);
    if (!child) return res.status(404).json({ code: 404, message: '配件不存在' });

    const parentId = Number(req.body.parent_id);
    if (!parentId) return res.status(400).json({ code: 400, message: '请指定要绑定的主机' });
    if (parentId === child.id) return res.status(400).json({ code: 400, message: '不能绑定到自己' });

    // 配件已绑定他机 → 拒绝
    if (child.parent_id && Number(child.parent_id) !== parentId) {
      return res.status(400).json({ code: 400, message: '该配件已绑定到其他主机，请先解除绑定' });
    }

    const parent = db.prepare('SELECT * FROM assets WHERE id=? AND deleted_at IS NULL').get(parentId);
    if (!parent) return res.status(404).json({ code: 404, message: '目标主机不存在' });
    if (parent.parent_id) return res.status(400).json({ code: 400, message: '目标资产本身是配件，不能作为主机' });

    // 主机判定：分类名含「主机」（如 台式主机）或目标已挂有子级
    const parentCat = parent.category_id ? db.prepare('SELECT name FROM categories WHERE id=?').get(parent.category_id) : null;
    const parentIsHost = (parentCat && parentCat.name.includes('主机')) || db.prepare('SELECT COUNT(*) as c FROM assets WHERE parent_id=? AND deleted_at IS NULL').get(parentId).c > 0;
    if (!parentIsHost) return res.status(400).json({ code: 400, message: '目标资产不是主机分类（分类名须含「主机」），无法绑定配件' });

    // 配件分类不得为主机分类
    const childCat = child.category_id ? db.prepare('SELECT name FROM categories WHERE id=?').get(child.category_id) : null;
    if (childCat && childCat.name.includes('主机')) return res.status(400).json({ code: 400, message: '主机类资产不能作为配件绑定到其他主机' });

    // 执行绑定：配件状态/位置/使用人同步为主机当前值（绑定即与主机一致）
    const tx = db.transaction(() => {
      db.prepare('UPDATE assets SET parent_id=?, status=?, location=?, current_user_id=?, updated_at=CURRENT_TIMESTAMP WHERE id=?')
        .run(parentId, parent.status, parent.location || '', parent.current_user_id || null, child.id);
      db.prepare("INSERT INTO asset_bind_logs (asset_id, parent_id, action, operator_id, operator_name, remark, created_at) VALUES (?, ?, 'BIND', ?, ?, ?, datetime('now','+8 hours'))")
        .run(child.id, parentId, req.user?.uid || null, req.user?.name || '管理员',
          `绑定到 ${parent.asset_no}，状态/位置/使用人已同步（「${getStatusLabel(parent.status)}」${parent.location ? ' · ' + parent.location : ''}）`);
      db.prepare("INSERT INTO asset_transactions (asset_id, type, user_id, operator_name, remark, created_at) VALUES (?, 'EDIT', ?, ?, ?, datetime('now','+8 hours'))")
        .run(child.id, req.user?.uid || null, req.user?.name || '管理员',
          `绑定到主机 ${parent.asset_no}（状态/位置/使用人已随主机联动）`);
    });
    tx();

    res.json({ code: 200, message: `已绑定到 ${parent.asset_no}`, data: { parent_id: parentId, status: parent.status } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// ★ 解除配件绑定（子脱离父）
router.delete('/:id/bind', requirePerm('asset_write'), (req, res) => {
  try {
    const db = getDb();
    const child = db.prepare('SELECT * FROM assets WHERE id=? AND deleted_at IS NULL').get(req.params.id);
    if (!child) return res.status(404).json({ code: 404, message: '配件不存在' });
    if (!child.parent_id) return res.status(400).json({ code: 400, message: '该资产未绑定任何主机，无需解绑' });

    const parent = db.prepare('SELECT asset_no FROM assets WHERE id=?').get(child.parent_id);
    const remark = req.body?.remark || (parent ? `解除与 ${parent.asset_no} 的绑定` : '解除绑定');

    const tx = db.transaction(() => {
      db.prepare('UPDATE assets SET parent_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(child.id);
      db.prepare("INSERT INTO asset_bind_logs (asset_id, parent_id, action, operator_id, operator_name, remark, created_at) VALUES (?, ?, 'UNBIND', ?, ?, ?, datetime('now','+8 hours'))")
        .run(child.id, child.parent_id, req.user?.uid || null, req.user?.name || '管理员', remark);
      db.prepare("INSERT INTO asset_transactions (asset_id, type, user_id, operator_name, remark, created_at) VALUES (?, 'EDIT', ?, ?, ?, datetime('now','+8 hours'))")
        .run(child.id, req.user?.uid || null, req.user?.name || '管理员', remark);
    });
    tx();

    res.json({ code: 200, message: '已解除绑定', data: { status: child.status } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 还原已删除（软删除）的资产
router.post('/:id/restore', requirePerm('asset_write'), (req, res) => {
  try {
    const db = getDb();
    const asset = db.prepare('SELECT * FROM assets WHERE id=?').get(req.params.id);
    if (!asset) return res.status(404).json({ code: 404, message: '资产不存在' });
    if (asset.deleted_at == null) return res.status(400).json({ code: 400, message: '该资产未被删除，无需还原' });

    // 根据流水历史推断还原后的状态
    const lastTx = db.prepare("SELECT type FROM asset_transactions WHERE asset_id=? AND type NOT IN ('SCRAP','EDIT') ORDER BY id DESC LIMIT 1").get(req.params.id);
    let status = 'IN_STOCK';
    if (lastTx) {
      if (lastTx.type === 'CHECK_OUT') status = 'IN_USE';
      else if (lastTx.type === 'MAINTENANCE') status = 'MAINTAINING';
      else status = 'IN_STOCK';
    }
    if (req.body && req.body.status) status = req.body.status;

    db.prepare("UPDATE assets SET deleted_at=NULL, status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?").run(status, req.params.id);
    db.prepare("INSERT INTO asset_transactions (asset_id, type, user_id, operator_name, remark, created_at) VALUES (?, 'EDIT', ?, ?, '还原资产', datetime('now','+8 hours'))")
      .run(req.params.id, req.user?.uid || req.body?.user_id || null, req.user?.name || req.body?.operator_name || '管理员');

    res.json({ code: 200, message: '资产已还原', data: { id: Number(req.params.id), status } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 删除资产（软删除）
router.delete('/:id', requirePerm('asset_write'), (req, res) => {
  try {
    const db = getDb();
    const oldAsset = db.prepare('SELECT * FROM assets WHERE id=? AND deleted_at IS NULL').get(req.params.id);
    if (!oldAsset) return res.status(404).json({ code: 404, message: '资产不存在或已删除' });

    // 先快照到回收站（保留原始状态，便于后续还原）
    const operator = { id: req.user?.uid || null, name: req.user?.name || '管理员' };
    saveToRecycle('assets', req.params.id, operator);

    // 软删除（标记删除时间 + 置为报废状态）
    const result = db.prepare("UPDATE assets SET deleted_at=CURRENT_TIMESTAMP, status='SCRAPPED', updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL").run(req.params.id);
    if (result.changes === 0) return res.status(404).json({ code: 404, message: '资产不存在或已删除' });
    // 记录操作流水
    db.prepare("INSERT INTO asset_transactions (asset_id, type, operator_name, remark, created_at) VALUES (?, 'SCRAP', '管理员', '软删除', datetime('now','+8 hours'))").run(req.params.id);
    res.json({ code: 200, message: '已移入回收站' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 批量删除（软删除）
router.post('/batch-delete', requirePerm('asset_write'), (req, res) => {
  try {
    const db = getDb();
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ code: 400, message: '请选择要删除的资产' });
    }
    const placeholders = ids.map(() => '?').join(',');
    const result = db.prepare(`UPDATE assets SET deleted_at=CURRENT_TIMESTAMP, status='SCRAPPED', updated_at=CURRENT_TIMESTAMP WHERE id IN (${placeholders}) AND deleted_at IS NULL`).run(...ids);
    // 批量记录流水
    const tx = db.transaction(() => {
      for (const id of ids) {
        db.prepare("INSERT INTO asset_transactions (asset_id, type, operator_name, remark, created_at) VALUES (?, 'SCRAP', '管理员', '批量删除', datetime('now','+8 hours'))").run(id);
      }
    });
    tx();
    res.json({ code: 200, message: `已移入回收站 ${result.changes} 条` });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 批量导入
router.post('/batch-import', requirePerm('asset_import'), (req, res) => {
  try {
    const db = getDb();
    const { assets } = req.body;
    if (!assets || !Array.isArray(assets) || assets.length === 0) {
      return res.status(400).json({ code: 400, message: '导入数据不能为空' });
    }

    let imported = 0;
    let errors = [];

    const tx = db.transaction(() => {
      for (let i = 0; i < assets.length; i++) {
        const a = assets[i];
        if (!a.asset_no || !a.name) {
          errors.push(`第 ${i + 1} 行: 资产编号和名称不能为空`);
          continue;
        }
        try {
          db.prepare(`INSERT INTO assets
            (asset_no, name, category_id, brand_model_id, supplier_id, sn, specs, status, purchase_date, purchase_price, warranty_expire, location, current_user_id, remark, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','+8 hours'), datetime('now','+8 hours'))`)
            .run(
              a.asset_no, a.name, a.category_id || null, a.brand_model_id || null,
              a.supplier_id || null, a.sn || '', (typeof a.specs === 'string' ? a.specs : JSON.stringify(a.specs || {})),
              a.status || 'IN_STOCK', a.purchase_date || null, a.purchase_price || 0,
              a.warranty_expire || null, a.location || '', a.current_user_id || null, a.remark || ''
            );
          imported++;
        } catch (e) {
          errors.push(`第 ${i + 1} 行 (${a.asset_no}): ${e.message}`);
        }
      }
    });
    tx();

    res.json({
      code: 200,
      message: `成功导入 ${imported} 条，失败 ${errors.length} 条`,
      data: { imported, failed: errors.length, errors: errors.slice(0, 10) }
    });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// CSV 批量导入
router.post('/batch-import-csv', requirePerm('asset_import'), (req, res) => {
  try {
    const db = getDb();
    const { csv, xlsx } = req.body;
    if (!csv && !xlsx) return res.status(400).json({ code: 400, message: '请提供 CSV 内容或 Excel 文件' });

    // 解析：支持 CSV 文本和 Excel (base64) 两种格式
    let csvText;
    if (xlsx) {
      const XLSX = require('xlsx');
      const wb = XLSX.read(Buffer.from(xlsx, 'base64'), { type: 'buffer' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      if (rows.length < 2) return res.status(400).json({ code: 400, message: 'Excel 至少需要表头和一行数据' });
      // 把第一行当表头，后面的转成 CSV 格式
      const headerRow = rows[0].map(h => String(h).trim());
      const csvLines = [headerRow.join(',')];
      for (let i = 1; i < rows.length; i++) {
        csvLines.push(rows[i].map(v => String(v).trim()).join(','));
      }
      csvText = csvLines.join('\n');
    } else {
      csvText = csv;
    }

    // 解析 CSV（兼容 \r\n 和 BOM）
    // 去除 BOM
    if (csvText.charCodeAt(0) === 0xFEFF) csvText = csvText.slice(1);
    // 统一换行符
    csvText = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = csvText.trim().split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
    if (lines.length < 2) return res.status(400).json({ code: 400, message: '至少需要表头和一行数据' });

    const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    const dataLines = lines.slice(1);

    let imported = 0, errors = [];
    const tx = db.transaction(() => {
      for (let i = 0; i < dataLines.length; i++) {
        const vals = dataLines[i].split(',').map(v => v.trim().replace(/^"|"$/g, ''));
        if (vals.length < 2) { errors.push(`第${i+2}行: 数据不完整`); continue; }
        const row = {};
        header.forEach((h, idx) => { row[h] = vals[idx] || ''; });

        if (!row['资产编号'] || !row['资产名称']) { errors.push(`第${i+2}行: 资产编号和名称不能为空`); continue; }
        try {
          db.prepare(`INSERT INTO assets (asset_no, name, category_id, brand_model_id, supplier_id, sn, status, purchase_date, purchase_price, warranty_expire, location, current_user_id, remark, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','+8 hours'),datetime('now','+8 hours'))`)
            .run(row['资产编号'], row['资产名称'], row['分类ID'] ? Number(row['分类ID']) : null, row['品牌型号ID'] ? Number(row['品牌型号ID']) : null, row['供应商ID'] ? Number(row['供应商ID']) : null, row['序列号'] || '', row['状态'] || 'IN_STOCK', row['购入日期'] || null, Number(row['购入价格'] || 0), row['保修到期'] || null, row['位置'] || '', row['使用人ID'] ? Number(row['使用人ID']) : null, row['备注'] || '');
          imported++;
        } catch(e) { errors.push(`第${i+2}行(${row['资产编号']}): ${e.message}`); }
      }
    });
    tx();
    res.json({ code: 200, message: `成功导入 ${imported} 条，失败 ${errors.length} 条`, data: { imported, failed: errors.length, errors: errors.slice(0,10) } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

module.exports = router;
