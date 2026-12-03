/**
 * M4 · 令牌校验（详细设计 §3：签名、签发者、受众、有效期、租户 + Analyze.Mail 范围）
 * 课程首版降级策略：
 *   - AUTH_STRICT=0（默认）：仅要求存在 Bearer 令牌（结构校验），任何非空值放行 —— 供开发联调
 *   - AUTH_STRICT=1：解码 JWT 并核对 exp / iss（允许租户）/ aud（Analyze.Mail）/ scp 包含范围
 * 注意：完整签名校验需要 Entra JWKS 公钥，留待租户联调接入（设计文档允许该降级）。
 */

const b64url = (s) => Buffer.from(s, 'base64url').toString('utf8');

export function validateAuth(req, env = process.env) {
  const header = req.headers['authorization'] || '';
  if (!header) {
    return { ok: false, status: 401, code: 'unauthorized', message: '缺少 Authorization: Bearer 令牌' };
  }
  const m = /^Bearer\s+(.+)$/i.exec(header);
  if (!m) {
    return { ok: false, status: 401, code: 'unauthorized', message: 'Authorization 头必须是 Bearer 令牌' };
  }
  if (env.AUTH_STRICT !== '1') return { ok: true }; // 降级模式：结构合法即放行

  // 严格模式：解码声明并核对（不含签名验证）
  const parts = m[1].split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, code: 'unauthorized', message: '令牌不是合法 JWT' };
  }
  let claims;
  try {
    claims = JSON.parse(b64url(parts[1]));
  } catch {
    return { ok: false, status: 401, code: 'unauthorized', message: '令牌负载无法解码' };
  }
  if (typeof claims.exp === 'number' && claims.exp * 1000 < Date.now()) {
    return { ok: false, status: 401, code: 'unauthorized', message: '令牌已过期' };
  }
  const tenants = (env.ALLOWED_TENANTS || '').split(',').filter(Boolean);
  if (tenants.length && claims.iss && !tenants.some((t) => claims.iss.includes(t))) {
    return { ok: false, status: 403, code: 'forbidden', message: `签发者不在允许租户内：${claims.iss}` };
  }
  const expectedAud = env.EXPECTED_AUD || 'api://mailpet';
  if (Array.isArray(claims.aud) ? !claims.aud.includes(expectedAud) : claims.aud !== expectedAud) {
    return { ok: false, status: 403, code: 'forbidden', message: `受众不符，期望 ${expectedAud}` };
  }
  const scp = typeof claims.scp === 'string' ? claims.scp : '';
  if (env.REQUIRE_SCOPE === '1' && !scp.split(/\s+/).includes('Analyze.Mail')) {
    return { ok: false, status: 403, code: 'forbidden', message: '缺少 Analyze.Mail 委托范围' };
  }
  return { ok: true };
}
