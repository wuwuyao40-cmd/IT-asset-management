const express = require('express');
const router = express.Router();
const { hashPassword, passwordPolicyError } = require('../lib/password');
const { requireAuth, requireAdmin, requirePerm, isAdmin } = require('../lib/auth');
const { PERMISSIONS } = require('../lib/permissions');

// 细粒度 RBAC：用户管理模块。读/改/删需 'users' 权限；新建用户仅管理员；授予他人权限(permissions)仅管理员
router.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return requirePerm('users')(req, res, next);
  if (req.method === 'POST') return requireAdmin(req, res, next);
  return requirePerm('users')(req, res, next);
});
const { getDb, buildUpdate, saveToRecycle } = require('../db/init');

router.get('/', (req, res) => {
  try {
    const db = getDb();
    const { keyword, department_id, status, issuable, page = 1, pageSize = 100 } = req.query;
    const offset = (page - 1) * pageSize;
    let where = [], params = [];
    if (keyword) {
      where.push('(u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR u.job_number LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    if (department_id) {
      where.push('u.department_id = ?');
      params.push(department_id);
    }
    if (status) {
      where.push('u.status = ?');
      params.push(status);
    }
    // issuable=1：仅返回可领用人员（在职且启用），用于出库/分配下拉，排除离职与禁用
    if (issuable) {
      where.push('u.status = ? AND u.is_active = ?');
      params.push('active', 1);
    }
    const whereSQL = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) as c FROM users u ${whereSQL}`).get(...params).c;
    const list = db.prepare(`
      SELECT u.*, d.name as department_name,
        (SELECT COUNT(*) FROM assets WHERE current_user_id=u.id AND deleted_at IS NULL) as asset_count
      FROM users u LEFT JOIN departments d ON u.department_id = d.id
      ${whereSQL} ORDER BY u.id DESC LIMIT ? OFFSET ?
    `).all(...params, Number(pageSize), Number(offset));
    res.json({ code: 200, data: { list, total, page: Number(page), pageSize: Number(pageSize) } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 权限定义清单（供管理员前端渲染授权勾选框）
router.get('/permissions/defs', requirePerm('users'), (req, res) => {
  try {
    res.json({ code: 200, data: { list: PERMISSIONS } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.post('/', (req, res) => {
  try {
    const db = getDb();
    const { name, email, phone, department_id, job_number, position, role, password } = req.body;
    if (!name) return res.status(400).json({ code: 400, message: '姓名不能为空' });
    // 2026-12-08：取消隐式默认密码 123456 —— 建号必须显式设置初始密码，并满足统一密码策略
    // 2026-10-20：新建账号一律 must_change_password=1（创建者知道初始密码，首登强制改密）
    const pwErr = passwordPolicyError(password);
    if (pwErr) return res.status(400).json({ code: 400, message: pwErr });
    const passwordHash = hashPassword(password);
    const result = db.prepare("INSERT INTO users (name, email, phone, department_id, job_number, position, role, password_hash, must_change_password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now','+8 hours'), datetime('now','+8 hours'))")
      .run(name, email || '', phone || '', department_id || null, job_number || '', position || '', role || 'user', passwordHash);
    res.json({ code: 200, message: '新增成功', data: { id: result.lastInsertRowid } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 离职清退：强制归还该用户名下全部在用资产 + 标记离职 + 禁用登录
function doDepart(db, user, operatorName) {
  const assets = db.prepare("SELECT id, asset_no FROM assets WHERE current_user_id=? AND deleted_at IS NULL").all(user.id);
  const tx = db.transaction(() => {
    for (const a of assets) {
      db.prepare("UPDATE assets SET status='IN_STOCK', current_user_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL").run(a.id);
      db.prepare(`INSERT INTO asset_transactions (asset_id, type, user_id, operator_name, department_id, remark, created_at)
        VALUES (?, 'RETURN', ?, ?, ?, ?, datetime('now','+8 hours'))`)
        .run(a.id, user.id, operatorName || '管理员', user.department_id || null, `离职清退-自动归还（原使用人 ${user.name}）`);
      // ★ 配件联动：该资产若是主机，名下配件（使用人可能为空而未被上一步命中）随主机一并清退归还
      const children = db.prepare("SELECT id FROM assets WHERE parent_id=? AND deleted_at IS NULL AND (status <> 'IN_STOCK' OR current_user_id IS NOT NULL)").all(a.id);
      for (const ch of children) {
        db.prepare("UPDATE assets SET status='IN_STOCK', current_user_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL").run(ch.id);
        db.prepare(`INSERT INTO asset_transactions (asset_id, type, user_id, operator_name, department_id, remark, created_at)
          VALUES (?, 'RETURN', ?, ?, ?, ?, datetime('now','+8 hours'))`)
          .run(ch.id, user.id, operatorName || '管理员', user.department_id || null, `离职清退-随主机 ${a.asset_no} 联动归还`);
      }
    }
    db.prepare("UPDATE users SET status='departed', departed_at=CURRENT_TIMESTAMP, is_active=0, updated_at=CURRENT_TIMESTAMP WHERE id=?").run(user.id);
  });
  tx();
  return assets.length;
}

router.put('/:id', (req, res) => {
  try {
    const db = getDb();
    // 授予/收回权限(permissions)仅主管理员可操作
    if ('permissions' in req.body && !isAdmin(req)) {
      return res.status(403).json({ code: 403, message: '无权限：仅管理员可授予/收回权限' });
    }
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ code: 404, message: '用户不存在' });
    // 办理离职：强制清退名下全部在用资产（无需先手动归还）
    if (req.body.status === 'departed' && user.status !== 'departed') {
      const cleared = doDepart(db, user, req.user?.name);
      res.json({ code: 200, message: `已办理离职，清退 ${cleared} 个资产` });
      return;
    }
    const allowed = ['name','email','phone','department_id','job_number','position','role','is_active','permissions'];
    const body = { ...req.body };
    delete body.status; // 状态变更统一走 /depart、/reinstate
    if ('permissions' in body) {
      body.permissions = JSON.stringify(Array.isArray(body.permissions) ? body.permissions : []);
    }
    const { sql, params } = buildUpdate('users', allowed, req.params.id, body);
    db.prepare(sql).run(...params);
    res.json({ code: 200, message: '更新成功' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const db = getDb();
    const assetCount = db.prepare("SELECT COUNT(*) as c FROM assets WHERE current_user_id=? AND deleted_at IS NULL").get(req.params.id).c;
    if (assetCount > 0) return res.status(400).json({ code: 400, message: `该用户还有 ${assetCount} 个资产在用，请先归还` });
    saveToRecycle('users', req.params.id, req.body);
    db.prepare('DELETE FROM users WHERE id=?').run(req.params.id);
    res.json({ code: 200, message: '删除成功，已移入回收站' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 管理员重置用户密码
router.put('/:id/reset-password', (req, res) => {
  try {
    const db = getDb();
    // 2026-12-08：取消隐式默认密码 —— 重置密码必须显式指定并满足统一策略
    const newPw = req.body.password;
    const pwErr = passwordPolicyError(newPw);
    if (pwErr) return res.status(400).json({ code: 400, message: pwErr });
    const hash = hashPassword(newPw);
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, req.params.id);
    res.json({ code: 200, message: '密码已重置为 ' + newPw });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 办理离职（离职清退）：强制归还名下全部在用资产 → 标记离职、禁用登录
router.post('/:id/depart', requireAdmin, (req, res) => {
  try {
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ code: 404, message: '用户不存在' });
    if (user.status === 'departed') return res.status(400).json({ code: 400, message: '该用户已处于离职状态' });
    const cleared = doDepart(db, user, req.user?.name);
    res.json({ code: 200, message: `已办理离职，清退 ${cleared} 个资产`, data: { cleared } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 复职：恢复在职、可登录、可重新领用
router.post('/:id/reinstate', requireAdmin, (req, res) => {
  try {
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ code: 404, message: '用户不存在' });
    if (user.status === 'active') return res.status(400).json({ code: 400, message: '该用户未离职，无需复职' });
    db.prepare("UPDATE users SET status='active', departed_at=NULL, is_active=1, updated_at=CURRENT_TIMESTAMP WHERE id=?").run(req.params.id);
    res.json({ code: 200, message: '已复职，账号恢复在职可用' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 历史使用资产：以该用户的每次领用(CHECK_OUT)为周期，配对同资产随后最近的一条归还(RETURN)。
// 归还流水保留原使用人 user_id，因此离职清退后仍可回溯；当前状态取资产主表实时值。
function buildUserAssetHistory(db, userId) {
  const checkouts = db.prepare(`
    SELECT t.id, t.asset_id, t.created_at AS checkout_at,
      a.asset_no, a.name AS asset_name, a.status AS current_status, a.deleted_at
    FROM asset_transactions t
    LEFT JOIN assets a ON t.asset_id = a.id
    WHERE t.user_id = ? AND t.type = 'CHECK_OUT'
    ORDER BY t.id DESC
  `).all(userId);
  if (!checkouts.length) return [];
  // 全量领还事件按 id 升序分组，用于界定「本次领用 → 下次领用之前」的归还
  const events = db.prepare("SELECT id, asset_id, type, created_at FROM asset_transactions WHERE type IN ('CHECK_OUT','RETURN') ORDER BY id").all();
  const byAsset = new Map();
  for (const e of events) {
    if (!byAsset.has(e.asset_id)) byAsset.set(e.asset_id, []);
    byAsset.get(e.asset_id).push(e);
  }
  return checkouts.map(co => {
    const evts = byAsset.get(co.asset_id) || [];
    const nextCheckout = evts.find(e => e.id > co.id && e.type === 'CHECK_OUT');
    const ret = evts.find(e => e.id > co.id && e.type === 'RETURN' && (!nextCheckout || e.id < nextCheckout.id));
    return {
      id: co.id, asset_id: co.asset_id,
      asset_no: co.asset_no || '', asset_name: co.asset_name || '',
      checkout_at: co.checkout_at || null,
      return_at: ret ? ret.created_at : null,
      current_status: co.current_status || null,
      deleted: !!co.deleted_at
    };
  });
}

// 获取用户详情（含名下资产 + 历史使用资产）
router.get('/:id/detail', (req, res) => {
  try {
    const db = getDb();
    const user = db.prepare("SELECT u.*, d.name as department_name FROM users u LEFT JOIN departments d ON u.department_id=d.id WHERE u.id=?").get(req.params.id);
    if (!user) return res.status(404).json({ code: 404, message: '用户不存在' });
    const assets = db.prepare(`
      SELECT a.*, c.name as category_name, bm.brand, bm.model, s.name as supplier_name
      FROM assets a
      LEFT JOIN categories c ON a.category_id=c.id
      LEFT JOIN brand_models bm ON a.brand_model_id=bm.id
      LEFT JOIN suppliers s ON a.supplier_id=s.id
      WHERE a.current_user_id=? ORDER BY a.updated_at DESC
    `).all(req.params.id);
    const history = buildUserAssetHistory(db, user.id);
    res.json({ code: 200, data: { user, assets, history } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 导出用户（CSV）
router.get('/export/csv', (req, res) => {
  try {
    const db = getDb();
    const list = db.prepare("SELECT u.name, u.email, u.phone, u.job_number, u.position, u.role, u.status, d.name as department_name FROM users u LEFT JOIN departments d ON u.department_id=d.id ORDER BY u.id").all();
    const header = '姓名,邮箱,手机,工号,职位,角色,状态,部门';
    const rows = list.map(r => `"${r.name}","${r.email||''}","${r.phone||''}","${r.job_number||''}","${r.position||''}","${r.role}","${r.status==='departed'?'离职':'在职'}","${r.department_name||''}"`).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=users-export.csv');
    res.send('\uFEFF' + header + '\n' + rows);
  } catch (err) { res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' }); }
});

// 下载用户导入模板（CSV）
router.get('/template', (req, res) => {
  const header = '姓名,密码,邮箱,手机,工号,职位,部门ID';
  const sample = '新用户甲,Init@2026,ji@company.com,13800001111,J010,工程师,1';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename=users-import-template.csv');
  res.send('\uFEFF' + header + '\n' + sample + '\n\n# 密码为必填列：至少 8 位，需同时包含字母和数字\n# 部门ID 请参考部门管理页面中的ID');
});

// CSV 批量导入用户
router.post('/batch-import-csv', (req, res) => {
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
      const headerRow = rows[0].map(h => String(h).trim());
      const csvLines = [headerRow.join(',')];
      for (let i = 1; i < rows.length; i++) {
        csvLines.push(rows[i].map(v => String(v).trim()).join(','));
      }
      csvText = csvLines.join('\n');
    } else {
      csvText = csv;
    }
    // 兼容 BOM 和 \r\n
    if (csvText.charCodeAt(0) === 0xFEFF) csvText = csvText.slice(1);
    csvText = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = csvText.trim().split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
    if (lines.length < 2) return res.status(400).json({ code: 400, message: '至少需要表头和一行数据' });
    const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    let imported = 0, errors = [];
    const tx = db.transaction(() => {
      for (let i = 0; i < lines.length - 1; i++) {
        const vals = lines[i+1].split(',').map(v => v.trim().replace(/^"|"$/g, ''));
        const row = {}; header.forEach((h, idx) => { row[h] = vals[idx] || ''; });
        if (!row['姓名']) { errors.push(`第${i+2}行: 姓名不能为空`); continue; }
        // 2026-12-08：CSV 的「密码」列必填，取消隐式默认 123456；单行不合规则跳过并回传原因
        const rowPwErr = passwordPolicyError(row['密码']);
        if (rowPwErr) { errors.push(`第${i+2}行(${row['姓名']}): ${rowPwErr}`); continue; }
        try {
          db.prepare("INSERT INTO users (name, email, phone, job_number, position, department_id, role, password_hash, must_change_password, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,1,datetime('now','+8 hours'),datetime('now','+8 hours'))")
            .run(row['姓名'], row['邮箱']||'', row['手机']||'', row['工号']||'', row['职位']||'', row['部门ID'] ? Number(row['部门ID']) : null, 'user', hashPassword(row['密码']));
          imported++;
        } catch(e) { errors.push(`第${i+2}行(${row['姓名']}): ${e.message}`); }
      }
    });
    tx();
    res.json({ code: 200, message: `成功导入 ${imported} 条，失败 ${errors.length} 条`, data: { imported, failed: errors.length, errors: errors.slice(0,10) } });
  } catch (err) { res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' }); }
});

// 批量导入用户
router.post('/batch-import', (req, res) => {
  try {
    const db = getDb();
    const { users } = req.body;
    if (!users || !Array.isArray(users)) return res.status(400).json({ code: 400, message: '数据不能为空' });
    let imported = 0, errors = [];
    const tx = db.transaction(() => {
      for (let i = 0; i < users.length; i++) {
        const u = users[i];
        if (!u.name) { errors.push(`第${i+1}行: 姓名不能为空`); continue; }
        // 2026-12-08：JSON 批量导入同样要求显式 password 字段，取消隐式默认 123456
        const jsonPwErr = passwordPolicyError(u.password);
        if (jsonPwErr) { errors.push(`第${i+1}行(${u.name}): ${jsonPwErr}`); continue; }
        try {
          db.prepare('INSERT INTO users (name, email, phone, department_id, job_number, position, role, password_hash, must_change_password) VALUES (?,?,?,?,?,?,?,?,1)')
            .run(u.name, u.email||'', u.phone||'', u.department_id||null, u.job_number||'', u.position||'', 'user', hashPassword(u.password));
          imported++;
        } catch(e) { errors.push(`第${i+1}行(${u.name}): ${e.message}`); }
      }
    });
    tx();
    res.json({ code: 200, message: `成功导入 ${imported} 条，失败 ${errors.length} 条`, data: { imported, failed: errors.length, errors: errors.slice(0,10) } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

module.exports = router;
