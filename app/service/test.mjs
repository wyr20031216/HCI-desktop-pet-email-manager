/** 契约测试（PHASE0.md D2 验收）：fixture-0 往返 + 故障注入 + 错误契约 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, computeSelectionHash } from './mock.mjs';

const FIXTURE0_PARAGRAPHS = [{ id: 'P1', text: '请组长提交初稿。' }];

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

function request(base, { fault, override } = {}) {
  const body = {
    requestId: '11111111-1111-4111-8111-111111111111',
    bodyVersion: 'test-body-version',
    selectionHash: computeSelectionHash(FIXTURE0_PARAGRAPHS),
    paragraphs: FIXTURE0_PARAGRAPHS,
    locale: 'zh-CN',
    timeZone: 'Asia/Shanghai',
    sentAt: '2026-11-25T09:00:00+08:00',
    ...override,
  };
  const headers = { 'Content-Type': 'application/json' };
  if (fault) headers['X-Fault'] = fault;
  return fetch(`${base}/api/v1/mail-analysis`, { method: 'POST', headers, body: JSON.stringify(body) });
}

test('健康检查列出 fixtures', async () => {
  const { base, stop } = await start();
  const r = await fetch(base + '/');
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.ok(j.fixtures.includes('fixture-0'));
  await stop();
});

test('fixture-0 往返：回送字段 + UTF-16 偏移', async () => {
  const { base, stop } = await start();
  const r = await request(base);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.requestId, '11111111-1111-4111-8111-111111111111');
  assert.equal(j.bodyVersion, 'test-body-version');
  assert.equal(j.modelVersion, 'mock');
  const a = j.actions[0];
  assert.equal(a.action.evidence.start, 3);
  assert.equal(a.action.evidence.end, 7);
  assert.equal(a.action.evidence.quote, '提交初稿');
  assert.equal(a.owner.evidence.start, 1);
  assert.equal(a.owner.evidence.end, 3);
  assert.deepEqual(a.dueRaw, { value: null, evidence: null, check: 'missing' });
  await stop();
});

test('selectionHash 不一致 → 400 invalid_request 并回带正确值', async () => {
  const { base, stop } = await start();
  const r = await request(base, { override: { selectionHash: 'wrong' } });
  assert.equal(r.status, 400);
  const j = await r.json();
  assert.equal(j.code, 'invalid_request');
  assert.equal(j.devExpectedSelectionHash, computeSelectionHash(FIXTURE0_PARAGRAPHS));
  await stop();
});

test('未匹配样本 → 400（mock 只返回已标注样本）', async () => {
  const { base, stop } = await start();
  const paragraphs = [{ id: 'P1', text: '不在样本库里的内容。' }];
  const r = await request(base, { override: { paragraphs, selectionHash: computeSelectionHash(paragraphs) } });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).code, 'invalid_request');
  await stop();
});

test('故障注入：rate_limited → 429 + Retry-After', async () => {
  const { base, stop } = await start();
  const r = await request(base, { fault: 'rate_limited' });
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '30');
  const j = await r.json();
  assert.equal(j.code, 'rate_limited');
  assert.equal(j.retryable, true);
  await stop();
});

test('故障注入：provider_error → 502', async () => {
  const { base, stop } = await start();
  const r = await request(base, { fault: 'provider_error' });
  assert.equal(r.status, 502);
  assert.equal((await r.json()).code, 'provider_error');
  await stop();
});

test('故障注入：invalid_json → 响应体不可解析', async () => {
  const { base, stop } = await start();
  const r = await request(base, { fault: 'invalid_json' });
  assert.equal(r.status, 200);
  await assert.rejects(() => r.json());
  await stop();
});

test('故障注入：bad_quote → check 降级 unverified 且无位置', async () => {
  const { base, stop } = await start();
  const r = await request(base, { fault: 'bad_quote' });
  const j = await r.json();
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
