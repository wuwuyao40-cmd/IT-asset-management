'use strict';
// 加盐密码哈希工具（基于 Node 内置 crypto.scrypt，无需第三方依赖）
// 存储格式： scrypt$<saltHex>$<hashHex>
// 兼容旧版 sha256(64位hex) 以便存量账号登录时透明升级。
const crypto = require('crypto');

const PREFIX = 'scrypt$';
const KEYLEN = 64;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, KEYLEN);
  return PREFIX + salt.toString('hex') + '$' + hash.toString('hex');
}

function verifyPassword(pw, stored) {
  if (!stored) return false;
  if (stored.startsWith(PREFIX)) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const candidate = crypto.scryptSync(String(pw), salt, KEYLEN);
    if (expected.length !== candidate.length) return false;
    return crypto.timingSafeEqual(expected, candidate);
  }
  // 旧版：明文 sha256（无盐）
  const legacy = crypto.createHash('sha256').update(String(pw)).digest('hex');
  return stored === legacy;
}

// 是否为旧版 sha256 哈希（用于登录成功后透明升级为 scrypt）
function isLegacy(stored) {
  return !!stored && !stored.startsWith(PREFIX);
}

module.exports = { hashPassword, verifyPassword, isLegacy };
