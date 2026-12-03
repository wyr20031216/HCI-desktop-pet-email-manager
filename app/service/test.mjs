/** 契约测试：服务管线（auth→校验→hash→provider→M6）+ verifyResult 纯函数边界 + auth 严格模式 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, computeSelectionHash } from './mock.mjs';
import { verifyResult } from './verify.mjs';
import { validateAuth } from './auth.mjs';

const FIXTURE0 = [{ id: 'P1', text: '请组长提交初稿。' }];

async function start() {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const stop = () => new Promise((r) => {
    server.closeAllConnections?.();
    server.close(() => r());
  });
  return { base, stop };
}

function request(base, { fault, override, auth = 'Bearer dev-token' } = {}) {
  const body = {
    requestId: '11111111-1111-4111-8111-111111111111',
    bodyVersion: 'test-body-version',
    selectionHash: computeSelectionHash(FIXTURE0),
    paragraphs: FIXTURE0,
    locale: 'zh-CN',
    timeZone: 'Asia/Shanghai',
    sentAt: '2026-11-25T09:00:00+08:00',
    ...override,
  };
  const headers = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = auth;
  if (fault) headers['X-Fault'] = fault;
  return fetch(`${base}/api/v1/mail-analysis`, { method: 'POST', headers, body: JSON.stringify(body) });
}

// ---------- 服务管线 ----------

test('健康检查列出 provider 与 fixtures', async () => {
  const { base, stop } = await start();
  const j = await (await fetch(base + '/')).json();
  assert.equal(j.ok, true);
  assert.equal(j.mode, 'mock');
  assert.ok(j.fixtures.includes('fixture-0'));
  await stop();
});

test('fixture-0 往返：M6 重算偏移 [3,7)/[1,3) + dueRaw missing', async () => {
  const { base, stop } = await start();
  const r = await request(base);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.requestId, '11111111-1111-4111-8111-111111111111');
  assert.equal(j.modelVersion, 'mock');
  const a = j.actions[0];
  assert.equal(a.action.check, 'located');
  assert.equal(a.action.evidence.start, 3);
  assert.equal(a.action.evidence.end, 7);
  assert.equal(a.action.evidence.quote, '提交初稿');
  assert.deepEqual(a.dueRaw, { value: null, evidence: null, check: 'missing' });
  await stop();
});

test('无令牌 → 401 unauthorized', async () => {
  const { base, stop } = await start();
  const r = await request(base, { auth: null });
  assert.equal(r.status, 401);
  assert.equal((await r.json()).code, 'unauthorized');
  await stop();
});

test('selectionHash 不一致 → 400 并回带正确值', async () => {
  const { base, stop } = await start();
  const r = await request(base, { override: { selectionHash: 'wrong' } });
  assert.equal(r.status, 400);
  const j = await r.json();
  assert.equal(j.code, 'invalid_request');
  assert.equal(j.devExpectedSelectionHash, computeSelectionHash(FIXTURE0));
  await stop();
});

test('未匹配样本 → 400', async () => {
  const { base, stop } = await start();
  const paragraphs = [{ id: 'P1', text: '不在样本库里的内容。' }];
  const r = await request(base, { override: { paragraphs, selectionHash: computeSelectionHash(paragraphs) } });
  assert.equal(r.status, 400);
  await stop();
});

test('注入 rate_limited → 429 + Retry-After', async () => {
  const { base, stop } = await start();
  const r = await request(base, { fault: 'rate_limited' });
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '30');
  const j = await r.json();
  assert.equal(j.code, 'rate_limited');
  assert.equal(j.retryable, true);
  await stop();
});

test('注入 provider_error → 502', async () => {
  const { base, stop } = await start();
  const r = await request(base, { fault: 'provider_error' });
  assert.equal(r.status, 502);
  await stop();
});

test('注入 invalid_json → 响应体不可解析', async () => {
  const { base, stop } = await start();
  const r = await request(base, { fault: 'invalid_json' });
  assert.equal(r.status, 200);
  await assert.rejects(() => r.json());
  await stop();
});

test('注入 bad_quote → M6 判 unverified 且无位置', async () => {
  const { base, stop } = await start();
  const j = await (await request(base, { fault: 'bad_quote' })).json();
  assert.equal(j.actions[0].action.check, 'unverified');
  assert.equal(j.actions[0].action.evidence, null);
  await stop();
});

test('缺 locale → 400', async () => {
  const { base, stop } = await start();
  const r = await request(base, { override: { locale: undefined } });
  assert.equal(r.status, 400);
  await stop();
});

// ---------- M6 verifyResult 纯函数边界 ----------

const paras = (text) => [{ id: 'P1', text }];
const field = (value, ev) => ({ value, evidence: ev ?? null });

test('M6：唯一命中 → located 且偏移为 UTF-16 半开区间', () => {
  const r = verifyResult({ summary: [], classification: { value: 'info_only', reason: field('x') }, actions: [{ action: field('引用', { paragraphId: 'P1', quote: '引用' }), owner: field('o'), dueRaw: field('d') }] }, paras('abc引用def'));
  assert.equal(r.ok, true);
  assert.deepEqual(r.actions[0].action.evidence, { paragraphId: 'P1', quote: '引用', start: 3, end: 5 });
});

test('M6：多次命中 → unverified', () => {
  const r = verifyResult({ summary: [], classification: { value: 'info_only', reason: field('x') }, actions: [{ action: field('a', { paragraphId: 'P1', quote: '重复' }), owner: field('o'), dueRaw: field('d') }] }, paras('重复出现重复'));
  assert.equal(r.actions[0].action.check, 'unverified');
  assert.equal(r.actions[0].action.evidence, null);
});

test('M6：无命中 → unverified', () => {
  const r = verifyResult({ summary: [], classification: { value: 'info_only', reason: field('x') }, actions: [{ action: field('a', { paragraphId: 'P1', quote: '不存在' }), owner: field('o'), dueRaw: field('d') }] }, paras('别的句子'));
  assert.equal(r.actions[0].action.check, 'unverified');
});

test('M6：值为空 → missing；无 evidence/段号不存在 → unverified', () => {
  const r = verifyResult({ summary: [], classification: { value: 'info_only', reason: field('x') }, actions: [{ action: field('a'), owner: field(null), dueRaw: field('d', { paragraphId: 'P9', quote: 'q' }) }] }, paras('文本'));
  assert.equal(r.actions[0].action.check, 'unverified');
  assert.equal(r.actions[0].owner.check, 'missing');
  assert.equal(r.actions[0].dueRaw.check, 'unverified');
});

test('M6：引文超 500 码点 / 事项超 20 / 枚举非法 → 整份拒绝', () => {
  const base = { summary: [], classification: { value: 'info_only', reason: field('x') } };
  const long = 'x'.repeat(501);
  assert.equal(verifyResult({ ...base, actions: [{ action: field('a', { paragraphId: 'P1', quote: long }), owner: field('o'), dueRaw: field('d') }] }, paras('文本')).ok, false);
  const many = Array.from({ length: 21 }, () => ({ action: field('a'), owner: field('o'), dueRaw: field('d') }));
  assert.equal(verifyResult({ ...base, actions: many }, paras('文本')).ok, false);
  assert.equal(verifyResult({ summary: [], classification: { value: '需行动' }, actions: [] }, paras('文本')).ok, false);
});

// ---------- M4 auth 严格模式 ----------

const fakeReq = (token) => ({ headers: token ? { authorization: `Bearer ${token}` } : {} });
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fakeJwt = (claims) => `${b64u({ alg: 'none' })}.${b64u(claims)}.sig`;

test('M4：降级模式放行任意 Bearer，拒绝缺失/非 Bearer', () => {
  assert.equal(validateAuth(fakeReq('anything'), {}).ok, true);
  assert.equal(validateAuth(fakeReq(null), {}).ok, false);
  assert.equal(validateAuth({ headers: { authorization: 'Basic abc' } }, {}).ok, false);
});

test('M4：严格模式核对 exp/aud/租户/scope', () => {
  const env = { AUTH_STRICT: '1', EXPECTED_AUD: 'api://mailpet', ALLOWED_TENANTS: 'school.onmicrosoft.com', REQUIRE_SCOPE: '1' };
  const good = fakeJwt({ exp: (Date.now() + 60000) / 1000, aud: 'api://mailpet', iss: 'https://login.school.onmicrosoft.com/x', scp: 'Analyze.Mail' });
  assert.equal(validateAuth(fakeReq(good), env).ok, true);
  const r1 = validateAuth(fakeReq(fakeJwt({ exp: (Date.now() - 60000) / 1000, aud: 'api://mailpet', scp: 'Analyze.Mail' })), env);
  assert.equal(r1.ok, false); assert.equal(r1.status, 401);
  const r2 = validateAuth(fakeReq(fakeJwt({ exp: (Date.now() + 60000) / 1000, aud: 'other', scp: 'Analyze.Mail' })), env);
  assert.equal(r2.ok, false); assert.equal(r2.status, 403);
  const r3 = validateAuth(fakeReq(fakeJwt({ exp: (Date.now() + 60000) / 1000, aud: 'api://mailpet', scp: 'Mail.Read' })), env);
  assert.equal(r3.ok, false); assert.equal(r3.status, 403);
});
