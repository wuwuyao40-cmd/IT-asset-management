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

// 密码策略（2026-12-08 统一为单一真相源）：≥8 位且同时含字母与数字
// 建号 / 重置密码 / 批量导入 / 用户自助改密 全部复用本函数，避免多处规则漂移
// 返回 null 表示通过，否则返回中文错误文案
function passwordPolicyError(pw, oldPw) {
  if (!pw) return '请设置初始密码';
  const s = String(pw);
  if (s.length < 8) return '密码至少 8 位';
  if (!/[A-Za-z]/.test(s) || !/[0-9]/.test(s)) return '密码需同时包含字母和数字';
  if (oldPw && s === oldPw) return '新密码不能与原密码相同';
  return null;
}

module.exports = { hashPassword, verifyPassword, isLegacy, passwordPolicyError };
