const express = require('express');
const router = express.Router();
const { getDb } = require('../db/init');
const { setSessionCookie, clearSessionCookie, requireAuth, requireAdmin } = require('../lib/auth');
const { hashPassword, verifyPassword, isLegacy } = require('../lib/password');

// ============ 登录限流（内存态，2026-10-19 上线）============
// 规则：同一 IP+用户名 连续失败 5 次 → 锁定 10 分钟（429）；登录成功即清零。
// 锁定按 IP+用户名 维度，攻击者无法跨 IP 锁定受害者；pm2 restart 即全部清零（应急解锁手段）。
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_MS = 10 * 60 * 1000;
const loginGuard = new Map(); // key: "ip|name" -> { fails, lockUntil }

function loginKey(req, name) {
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  return ip + '|' + String(name || '');
}
function lockedRemainMs(key) {
  const rec = loginGuard.get(key);
  if (rec && rec.lockUntil && rec.lockUntil > Date.now()) return rec.lockUntil - Date.now();
  return 0;
}
function recordLoginFail(key) {
  const rec = loginGuard.get(key) || { fails: 0, lockUntil: 0 };
  rec.fails += 1;
  if (rec.fails >= LOGIN_MAX_FAILS) {
    rec.fails = 0;
    rec.lockUntil = Date.now() + LOGIN_LOCK_MS;
  }
  loginGuard.set(key, rec);
  // 懒清理：map 过大时扫掉已过期/无锁定的旧记录，防内存膨胀
  if (loginGuard.size > 5000) {
    const now = Date.now();
    for (const [k, v] of loginGuard) {
      if (!v.lockUntil || v.lockUntil <= now) loginGuard.delete(k);
    }
  }
}

// 登录
router.post('/login', (req, res) => {
  try {
    const db = getDb();
    const { name, password } = req.body;
    if (!name || !password) return res.status(400).json({ code: 400, message: '请输入姓名和密码' });

    const key = loginKey(req, name);
    const waitMs = lockedRemainMs(key);
    if (waitMs > 0) {
      return res.status(429).json({ code: 429, message: `失败次数过多，账号已临时锁定，请 ${Math.ceil(waitMs / 60000)} 分钟后再试` });
    }

    const user = db.prepare('SELECT id, name, role, password_hash, is_active, permissions, must_change_password FROM users WHERE name=? AND is_active=1').get(name);
    // 防用户枚举：用户不存在与密码错误统一 401 同报文，且都计入限流
    if (!user) {
      recordLoginFail(key);
      return res.status(401).json({ code: 401, message: '用户名或密码错误' });
    }

    if (!verifyPassword(password, user.password_hash)) {
      recordLoginFail(key);
      return res.status(401).json({ code: 401, message: '用户名或密码错误' });
    }
    loginGuard.delete(key);
    // 旧版 sha256 哈希透明升级为 scrypt（下次登录即生效，无需改密码）
    if (isLegacy(user.password_hash)) {
      try { db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(password), user.id); } catch (e) {}
    }

    const dept = db.prepare('SELECT name FROM departments WHERE id=(SELECT department_id FROM users WHERE id=?)').get(user.id);
    const userData = {
      id: user.id, name: user.name, role: user.role,
      permissions: (() => { try { return user.permissions ? JSON.parse(user.permissions) : [] } catch { return [] } })(),
      department_name: dept?.name || '',
      must_change_password: user.must_change_password === 1
    };
    // 下发 HttpOnly 签名会话 cookie（后端据此识别身份与角色）；传入 req 以自动判定 Secure 标记
    setSessionCookie(res, req, userData);
    res.json({
      code: 200, message: '登录成功',
      data: userData
    });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 获取当前登录用户信息（含权限），用于前端刷新权限
router.get('/me', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const u = db.prepare('SELECT id, name, role, permissions, is_active, must_change_password FROM users WHERE id=?').get(req.user.uid);
    if (!u) return res.status(404).json({ code: 404, message: '用户不存在' });
    const permissions = (() => { try { return u.permissions ? JSON.parse(u.permissions) : [] } catch { return [] } })();
    res.json({
      code: 200,
      data: { id: u.id, name: u.name, role: u.role, permissions, is_admin: u.role === 'admin', must_change_password: u.must_change_password === 1 }
    });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 退出登录（清除会话 cookie）
router.post('/logout', (req, res) => {
  try {
    clearSessionCookie(res, req);
    res.json({ code: 200, message: '已退出登录' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 注册新用户（仅管理员可创建账号）
router.post('/register', requireAdmin, (req, res) => {
  try {
    const db = getDb();
    const { name, password, email, phone, department_id } = req.body;
    if (!name || !password) return res.status(400).json({ code: 400, message: '姓名和密码不能为空' });
    if (password.length < 4) return res.status(400).json({ code: 400, message: '密码至少4位' });

    const existing = db.prepare('SELECT id FROM users WHERE name=?').get(name);
    if (existing) return res.status(400).json({ code: 400, message: '该用户名已被注册' });

    const r = db.prepare("INSERT INTO users (name,password_hash,email,phone,department_id,role,must_change_password,created_at,updated_at) VALUES (?,?,?,?,?,?,1,datetime('now','+8 hours'),datetime('now','+8 hours'))")
      .run(name, hashPassword(password), email||'', phone||'', department_id||null, 'user');
    const userData = { id: Number(r.lastInsertRowid), name, role: 'user' };
    res.json({ code: 200, message: '注册成功', data: userData });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 越权校验：仅本人或管理员可改/验密码（2026-10-19 修复 IDOR）
function canTouchUser(req, user_id) {
  return Number(user_id) === Number(req.user.uid) || req.user.role === 'admin';
}

// 新密码策略（2026-10-20 升级）：≥8 位且同时含字母和数字，且不能与原密码相同
function passwordPolicyError(newPassword, oldPassword) {
  if (!newPassword || newPassword.length < 8) return '新密码至少 8 位';
  if (!/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) return '新密码需同时包含字母和数字';
  if (oldPassword && newPassword === oldPassword) return '新密码不能与原密码相同';
  return null;
}

// 改密成功后的统一收尾：清强制改密标记 + 重发不含 mcp 的会话 Cookie
function afterPasswordChanged(db, res, req, userId, newHash) {
  db.prepare("UPDATE users SET password_hash=?, must_change_password=0, updated_at=datetime('now','+8 hours') WHERE id=?").run(newHash, userId);
  const fresh = db.prepare('SELECT id, name, role, permissions FROM users WHERE id=?').get(userId);
  if (fresh) setSessionCookie(res, req, { ...fresh, must_change_password: 0 });
}

// 修改密码（需登录）
router.put('/change-password', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const { user_id, old_password, new_password } = req.body;
    if (!user_id || !old_password || !new_password) return res.status(400).json({ code: 400, message: '缺少参数' });
    if (!canTouchUser(req, user_id)) return res.status(403).json({ code: 403, message: '只能修改本人密码' });

    const user = db.prepare('SELECT id,name,password_hash FROM users WHERE id=?').get(user_id);
    if (!user) return res.status(404).json({ code: 404, message: '用户不存在' });
    if (!verifyPassword(old_password, user.password_hash)) return res.status(401).json({ code: 401, message: '原密码错误' });
    const policyErr = passwordPolicyError(new_password, old_password);
    if (policyErr) return res.status(400).json({ code: 400, message: policyErr });

    afterPasswordChanged(db, res, req, user_id, hashPassword(new_password));
    res.json({ code: 200, message: '密码修改成功' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 验证密码（需登录）
router.post('/verify-password', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const { user_id, password } = req.body;
    if (!user_id || !password) return res.status(400).json({ code: 400, message: '缺少参数' });
    if (!canTouchUser(req, user_id)) return res.status(403).json({ code: 403, message: '只能验证本人密码' });
    const user = db.prepare('SELECT password_hash FROM users WHERE id=?').get(user_id);
    if (!user) return res.status(404).json({ code: 404, message: '用户不存在' });
    if (!verifyPassword(password, user.password_hash)) return res.status(401).json({ code: 401, message: '原密码错误' });
    res.json({ code: 200, message: '验证通过' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 修改密码（POST 兼容旧调用，需登录）
router.post('/change-password', requireAuth, (req, res) => {
  try {
    const db = getDb();
    const { user_id, old_password, new_password } = req.body;
    if (!canTouchUser(req, user_id)) return res.status(403).json({ code: 403, message: '只能修改本人密码' });
    const user = db.prepare('SELECT password_hash FROM users WHERE id=?').get(user_id);
    if (!user) return res.status(404).json({ code: 404, message: '用户不存在' });
    if (!verifyPassword(old_password, user.password_hash)) return res.status(401).json({ code: 401, message: '原密码错误' });
    const policyErr = passwordPolicyError(new_password, old_password);
    if (policyErr) return res.status(400).json({ code: 400, message: policyErr });
    afterPasswordChanged(db, res, req, user_id, hashPassword(new_password));
    res.json({ code: 200, message: '密码修改成功' });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

// 部门列表（注册用）
router.get('/departments', (req, res) => {
  try {
    const db = getDb();
    const list = db.prepare('SELECT id, name FROM departments ORDER BY id').all();
    res.json({ code: 200, data: { list } });
  } catch (err) {
    res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
  }
});

module.exports = router;
