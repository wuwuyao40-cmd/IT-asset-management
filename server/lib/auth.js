// 轻量签名 Cookie 鉴权（HttpOnly，防普通用户越权写）
// 设计：登录成功后端下发 itam_sid（HMAC 签名），后端每个请求解析 cookie 识别身份。
// 普通用户：所有 GET 可读（requireAuth）；写操作（POST/PUT/DELETE）仅 admin（requireAdmin）。
const crypto = require('crypto');
const { PERMISSION_KEYS } = require('./permissions');

// 安全（2026-12-08）：移除内置兜底密钥。公开仓库中的默认密钥可被用于伪造任意会话，
// 因此缺失 SESSION_SECRET 时直接拒绝启动，强制每次部署显式注入（见 server/.env.example）。
const SECRET = process.env.SESSION_SECRET;
if (!SECRET || SECRET.length < 16) {
  console.error('[FATAL] 未配置 SESSION_SECRET（长度需 ≥ 16 位），拒绝启动。');
  console.error('        请在 server/.env 中设置 SESSION_SECRET=<随机字符串>，参考 server/.env.example。');
  process.exit(1);
}
const COOKIE_NAME = 'itam_sid';
const MAX_AGE = 7 * 24 * 3600 * 1000; // 7 天

// 把任意 permissions 值规整为数组（兼容 DB 中的 JSON 字符串或已解析数组）
function normalizePerms(p) {
  if (Array.isArray(p)) return p.filter(k => PERMISSION_KEYS.includes(k));
  if (typeof p === 'string' && p.trim()) {
    try { return JSON.parse(p).filter(k => PERMISSION_KEYS.includes(k)); } catch { return []; }
  }
  return [];
}

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

function sign(payload) {
  const body = b64url(payload);
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}

function verify(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expect = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  // 防时序攻击的常数比较
  const a = Buffer.from(sig), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
}

function parseCookies(req) {
  const h = req.headers.cookie;
  if (!h) return {};
  return h.split(';').reduce((acc, p) => {
    const i = p.indexOf('=');
    if (i < 0) return acc;
    acc[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
    return acc;
  }, {});
}

// 第三个参数 req 可选：当请求本身走 HTTPS（req.secure）时自动给 cookie 加 Secure 标记，
// 防止会话 cookie 在明文 HTTP 链路上被劫持。也可用环境变量 COOKIE_SECURE=true 强制开启。
function setSessionCookie(res, req, user) {
  const payload = {
    uid: user.id, name: user.name, role: user.role,
    permissions: normalizePerms(user.permissions), iat: Date.now(),
    // mcp = must_change_password：1 表示首登/弱口令待改密，JWT 携带供强制改密闸判定
    mcp: user.must_change_password ? 1 : 0
  };
  const secure = (req && req.secure === true) || process.env.COOKIE_SECURE === 'true';
  res.cookie(COOKIE_NAME, sign(payload), {
    httpOnly: true,
    sameSite: 'lax',
    secure: !!secure,
    maxAge: MAX_AGE
  });
}

function clearSessionCookie(res, req) {
  const secure = (req && req.secure === true) || process.env.COOKIE_SECURE === 'true';
  res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: 'lax', secure: !!secure });
}

function currentUser(req) {
  const c = parseCookies(req);
  return verify(c[COOKIE_NAME]);
}

function requireAuth(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ code: 401, message: '未登录或登录已过期，请重新登录' });
  req.user = u;
  next();
}

function requireAdmin(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ code: 401, message: '未登录或登录已过期，请重新登录' });
  req.user = u;
  if (u.role !== 'admin') return res.status(403).json({ code: 403, message: '无权限：该操作仅管理员可执行' });
  next();
}

// 细粒度权限守卫：管理员(role=admin)始终放行；普通用户需具备 perm 权限。
// 用于把"仪表盘/用户管理/出库…"等能力逐项授予普通用户。
function requirePerm(perm) {
  return (req, res, next) => {
    const u = currentUser(req);
    if (!u) return res.status(401).json({ code: 401, message: '未登录或登录已过期，请重新登录' });
    req.user = u;
    if (u.role === 'admin') return next();
    const perms = Array.isArray(u.permissions) ? u.permissions : [];
    if (!perms.includes(perm)) {
      return res.status(403).json({ code: 403, message: `无权限：需要「${perm}」权限` });
    }
    next();
  };
}

// 同步判断（供路由内联使用）：仅管理员可操作（如授予他人权限）
function isAdmin(req) {
  const u = currentUser(req);
  return !!u && u.role === 'admin';
}

// 强制改密闸（2026-10-20）：JWT 携带 mcp=1（首登/弱口令待改）时，
// 除白名单（改密本身/退出/查自身）外一律 403，防止绕过前端守卫直接调 API。
// 注意：挂载在 app.use('/api', ...) 时 req.path 已去掉 /api 前缀。
const MCP_WHITELIST = new Set(['/auth/change-password', '/auth/logout', '/auth/me']);
function requirePasswordChanged(req, res, next) {
  const u = currentUser(req);
  if (u && u.mcp === 1 && !MCP_WHITELIST.has(req.path)) {
    return res.status(403).json({ code: 403, message: '为保障账号安全，请先修改初始密码', must_change_password: true });
  }
  next();
}

module.exports = { COOKIE_NAME, setSessionCookie, clearSessionCookie, requireAuth, requireAdmin, requirePerm, isAdmin, currentUser, normalizePerms, requirePasswordChanged };
