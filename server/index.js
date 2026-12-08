'use strict';
// 加载 .env（零依赖），必须在其它 require 之前执行，确保 SESSION_SECRET 等环境变量先生效
(function loadEnv() {
  try {
    const fs = require('fs');
    const path = require('path');
    const f = path.join(__dirname, '.env');
    if (fs.existsSync(f)) {
      const txt = fs.readFileSync(f, 'utf8');
      for (const line of txt.split('\n')) {
        const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
        if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch (e) { /* 忽略 .env 读取错误 */ }
})();

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const https = require('https');

const { initDb } = require('./db/init');

const app = express();
const PORT = Number(process.env.PORT) || 3003;

// 同源 SPA（前端由本服务同一端口提供），默认禁止跨域带凭证请求；如需跨域可在环境变量 CORS_ORIGIN 指定（逗号分隔的白名单）。
const allowedOrigin = process.env.CORS_ORIGIN;
app.use(cors({
  credentials: true,
  origin: (origin, cb) => {
    if (!origin) return cb(null, true); // 同源 / 非浏览器请求放行
    if (!allowedOrigin) return cb(null, false); // 未配置则一律拒绝跨域（防任意站点带凭证访问）
    const list = String(allowedOrigin).split(',').map(s => s.trim());
    if (list.includes(origin)) return cb(null, origin);
    return cb(null, false);
  }
}));
app.use(express.json());

// 最小来源防护：仅允许白名单来源（默认私有网段/Loopback）访问 /api
// 防用户隐私全网裸奔。关闭：ENABLE_IP_GUARD=false；精确放行：ALLOWED_IPS / ALLOWED_CIDRS
const ipGuard = require('./lib/ipguard');
app.use('/api', ipGuard());

// 强制改密闸：JWT mcp=1（首登/弱口令待改）时仅放行改密/退出/查自身
const { requirePasswordChanged } = require('./lib/auth');
app.use('/api', requirePasswordChanged);

// 初始化数据库（同步 getDb 的前置条件）
const initPromise = initDb().then(() => {
  console.log('✓ 数据库初始化完成');
}).catch(err => {
  console.error('数据库初始化失败:', err);
});

let dbReady = false;
initPromise.then(() => { dbReady = true; });

// 中间件：确保数据库就绪
app.use('/api', (req, res, next) => {
  if (dbReady) return next();
  initPromise.then(() => next()).catch(() => {
    res.status(500).json({ code: 500, message: '数据库初始化中，请稍后重试' });
  });
});

// 路由
app.use('/api/assets', require('./routes/assets'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/categories', require('./routes/categories'));
app.use('/api/users', require('./routes/users'));
app.use('/api/departments', require('./routes/departments'));
app.use('/api/suppliers', require('./routes/suppliers'));
app.use('/api/maintenance', require('./routes/maintenance'));
app.use('/api/transactions', require('./routes/transactions'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/recycle-bin', require('./routes/recycle'));
app.use('/api/status-options', require('./routes/statusOptions'));

// 静态文件（生产环境）
app.use(express.static(path.join(__dirname, '../client/dist')));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ code: 404, message: '接口不存在' });
  }
  res.sendFile(path.join(__dirname, '../client/dist/index.html'));
});

// 全局错误处理：记录完整错误到服务端日志，但只向客户端返回通用信息（不泄露表结构/路径等内部细节）
app.use((err, req, res, next) => {
  console.error('[UNHANDLED ERROR]', (err && err.stack) || err);
  if (res.headersSent) return next(err);
  res.status(500).json({ code: 500, message: '服务器内部错误，请稍后重试' });
});

// 启动服务：若 server/ssl/{key,cert}.pem 存在则启用 HTTPS（自签证书），否则回退 HTTP。
// HTTPS 模式下 express 直接终止 TLS，req.secure 自动为 true，会话 cookie 会带上 Secure 标记。
function startServer() {
  const sslKey = path.join(__dirname, 'ssl', 'key.pem');
  const sslCert = path.join(__dirname, 'ssl', 'cert.pem');
  if (fs.existsSync(sslKey) && fs.existsSync(sslCert)) {
    try {
      const opts = { key: fs.readFileSync(sslKey), cert: fs.readFileSync(sslCert) };
      https.createServer(opts, app).listen(PORT, '0.0.0.0', () => {
        console.log(`✓ IT资产管理系统后端服务启动成功（HTTPS）`);
        console.log(`  监听地址: https://localhost:${PORT}`);
      });
      return;
    } catch (e) {
      console.error('读取 SSL 证书失败，回退 HTTP:', e.message);
    }
  }
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`✓ IT资产管理系统后端服务启动成功`);
    console.log(`  监听地址: http://localhost:${PORT}`);
  });
}

startServer();
