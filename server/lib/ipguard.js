'use strict';

/**
 * 最小来源防护：仅允许白名单来源访问 /api，避免用户隐私全网裸奔。
 *
 * 行为（默认，未配置 ALLOWED_IPS / ALLOWED_CIDRS 时）：
 *   - 允许 Loopback（127.0.0.1 / ::1）与私有网段（10.* / 172.16-31.* / 192.168.* / 169.254.* / IPv6 ULA）
 *   - 其余来源一律 403
 *
 * 环境变量：
 *   ENABLE_IP_GUARD = 'false'   关闭防护（紧急情况逃生口）
 *   ALLOWED_IPS      = '1.2.3.4,5.6.7.8'   仅允许这些精确 IP（设置后不再回退到私有网段）
 *   ALLOWED_CIDRS    = '192.168.0.0/16,10.0.0.0/8'  额外允许的 CIDR
 *
 * 适用于直连部署（无反向代理）；若前面有 nginx 等，请设置 trust proxy 并改用 X-Forwarded-For。
 */

function normalizeIp(ip) {
  if (!ip) return '';
  if (ip.startsWith('::ffff:')) return ip.slice(7); // IPv4-mapped IPv6
  return ip;
}

function ipToLong(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (let i = 0; i < 4; i++) {
    const p = Number(parts[i]);
    if (!Number.isInteger(p) || p < 0 || p > 255) return null;
    n = (n << 8) + p;
  }
  return n >>> 0;
}

function inCidr(ip, cidr) {
  const [base, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  const ipLong = ipToLong(ip);
  const baseLong = ipToLong(base);
  if (ipLong === null || baseLong === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : (0xFFFFFFFF << (32 - bits)) >>> 0;
  return (ipLong & mask) === (baseLong & mask);
}

function isPrivate(ip) {
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('10.')) return true;
  if (ip.startsWith('192.168.')) return true;
  if (ip.startsWith('169.254.')) return true;
  if (ip.startsWith('172.')) {
    const second = Number(ip.split('.')[1]);
    if (second >= 16 && second <= 31) return true;
  }
  // IPv6 链路本地 / 唯一本地地址
  if (ip === '::1' || ip.startsWith('fe80') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
  return false;
}

function getClientIp(req) {
  let ip = req.ip || (req.socket && req.socket.remoteAddress) || '';
  return normalizeIp(ip);
}

module.exports = function ipGuard() {
  const enabled = process.env.ENABLE_IP_GUARD !== 'false';
  if (!enabled) return (req, res, next) => next();

  const allowedIps = (process.env.ALLOWED_IPS || '')
    .split(',').map(s => s.trim()).filter(Boolean);
  const allowedCidrs = (process.env.ALLOWED_CIDRS || '')
    .split(',').map(s => s.trim()).filter(Boolean);
  const hasExplicit = allowedIps.length > 0 || allowedCidrs.length > 0;

  return function (req, res, next) {
    const ip = getClientIp(req);
    const allowed =
      allowedIps.includes(ip) ||
      allowedCidrs.some(c => inCidr(ip, c)) ||
      (!hasExplicit && isPrivate(ip));
    if (allowed) return next();
    return res.status(403).json({ code: 403, message: '来源不在允许列表内' });
  };
};
