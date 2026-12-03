#!/usr/bin/env node
/**
 * MailPet 分析服务入口（M4 受理 → M5 Provider → M6 核验）
 * 默认 mock 模式（MOCK=1）；MOCK=0 + DASHSCOPE_API_KEY 切换真实百炼调用。
 * 故障注入：请求头 X-Fault 或 ?fail= invalid_json | bad_quote | rate_limited | provider_error | timeout
 */
import http from 'node:http';
import { createHash } from 'node:crypto';
import { validateAuth } from './auth.mjs';
import { createProvider, loadFixtures, NoFixtureError } from './providers.mjs';
import { verifyResult } from './verify.mjs';

const PORT = Number(process.env.PORT || 8787);
const LIMITS = { maxParagraphs: 30, maxCodePoints: 12000, requestTimeoutMs: 20000 };

// selectionHash：无额外空白 UTF-8 JSON 数组 [[id,text],...] 的 SHA-256（契约 §0.1）
export function computeSelectionHash(paragraphs) {
  const json = JSON.stringify(paragraphs.map((p) => [p.id, p.text]));
  return createHash('sha256').update(Buffer.from(json, 'utf8')).digest('hex');
}

function validateRequest(req) {
  if (!req || typeof req !== 'object') return '请求体必须是 JSON 对象';
  if (!req.requestId) return 'requestId 必填（客户端生成 UUID）';
  if (!req.bodyVersion) return 'bodyVersion 必填（客户端计算，服务端仅回传）';
  if (typeof req.selectionHash !== 'string' || !req.selectionHash) return 'selectionHash 必填';
  if (!Array.isArray(req.paragraphs) || req.paragraphs.length === 0) return 'paragraphs 不能为空';
  if (req.paragraphs.length > LIMITS.maxParagraphs) return `超过 ${LIMITS.maxParagraphs} 段上限`;
  const ids = new Set();
  let codePoints = 0;
  for (const p of req.paragraphs) {
    if (!p || typeof p.id !== 'string' || !p.id || typeof p.text !== 'string' || !p.text) return '段号与文本均不得为空';
    if (ids.has(p.id)) return `段号重复：${p.id}`;
    ids.add(p.id);
    codePoints += Array.from(p.text).length;
  }
  if (codePoints > LIMITS.maxCodePoints) return `超过 ${LIMITS.maxCodePoints} 码点上限`;
  if (!req.locale || !req.timeZone) return 'locale 与 timeZone 必填';
  return null;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Fault, Authorization',
};

function send(res, status, body, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...extraHeaders });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function sendError(res, status, requestId, code, retryable, extra = {}, headers = {}) {
  send(res, status, { requestId: requestId ?? null, code, retryable, ...extra }, headers);
}

const provider = createProvider(process.env);

function handleAnalysis(req, res, fault) {
  // M4：令牌校验
  const auth = validateAuth(req, process.env);
  if (!auth.ok) return sendError(res, auth.status, null, auth.code, false, { message: auth.message });

  let chunks = '';
  req.on('data', (c) => (chunks += c));
  req.on('end', async () => {
    let body;
    try {
      body = JSON.parse(chunks);
    } catch {
      return sendError(res, 400, null, 'invalid_request', false, { message: '请求体不是合法 JSON' });
    }
    const invalid = validateRequest(body);
    if (invalid) return sendError(res, 400, body.requestId, 'invalid_request', false, { message: invalid });

    const expected = computeSelectionHash(body.paragraphs);
    if (body.selectionHash !== expected) {
      return sendError(res, 400, body.requestId, 'invalid_request', false, {
        message: 'selectionHash 与服务端重算不一致',
        devExpectedSelectionHash: expected,
      });
    }

    const echo = { requestId: body.requestId, bodyVersion: body.bodyVersion, selectionHash: body.selectionHash };

    // 传输层故障注入（不产生任务）
    if (fault === 'invalid_json') return send(res, 200, '{"broken":', { 'X-Mock-Fault': 'invalid_json' });
    if (fault === 'rate_limited') {
      return sendError(res, 429, body.requestId, 'rate_limited', true, { retryAfterSeconds: 30 }, { 'Retry-After': '30' });
    }
    if (fault === 'provider_error') {
      return sendError(res, 502, body.requestId, 'provider_error', true, { message: '模拟供应商/结构错误' });
    }
    if (fault === 'timeout') {
      setTimeout(() => sendError(res, 504, body.requestId, 'timeout', true), LIMITS.requestTimeoutMs);
      return;
    }

    // M5：模型调用 → 原始输出（真实供应商返回 JSON 字符串，统一解析为对象）
    let raw;
    try {
      raw = await provider.invoke(body);
      if (typeof raw === 'string') raw = JSON.parse(raw);
    } catch (e) {
      if (e instanceof SyntaxError) {
        return sendError(res, 502, body.requestId, 'provider_error', true, { message: '模型输出不是合法 JSON' });
      }
      if (e instanceof NoFixtureError) {
        return sendError(res, 400, body.requestId, 'invalid_request', false, { message: e.message });
      }
      if (e.code === 'timeout') return sendError(res, 504, body.requestId, 'timeout', true);
      if (e.code === 'rate_limited') {
        return sendError(res, 429, body.requestId, 'rate_limited', true, { retryAfterSeconds: Number(e.retryAfter) || 30 }, { 'Retry-After': String(e.retryAfter || 30) });
      }
      return sendError(res, 502, body.requestId, 'provider_error', true, { message: e.message });
    }

    // 引文故障注入：把动作引文改成原文中不存在的句子 → M6 必然判 unverified
    if (fault === 'bad_quote') {
      for (const a of raw.actions ?? []) {
        if (a.action?.evidence) a.action.evidence.quote = '这句引文在原段落中不存在';
      }
    }

    // M6：结构检查 + 引文定位（位置一律由服务端重算）
    const verified = verifyResult(raw, body.paragraphs);
    if (!verified.ok) {
      return sendError(res, 502, body.requestId, 'provider_error', true, { message: verified.message });
    }
    send(res, 200, { ...verified, ...echo, modelVersion: provider.modelVersion, templateVersion: provider.templateVersion });
  });
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const fault = req.headers['x-fault'] || url.searchParams.get('fail') || '';
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (req.method === 'GET' && url.pathname === '/') {
      return send(res, 200, {
        ok: true,
        mode: provider.name,
        modelVersion: provider.modelVersion,
        fixtures: loadFixtures().map((f) => f.name),
      });
    }
    // 浏览器演示：把指定 fixture 走完整管线（Provider→M6）并返回核验结果；?fault=bad_quote 可看降级态
    if (req.method === 'GET' && url.pathname === '/demo') {
      const fault = url.searchParams.get('fault') || '';
      const fixtures = loadFixtures();
      const name = url.searchParams.get('fixture') || fixtures[0]?.name;
      const fixture = fixtures.find((f) => f.name === name);
      if (!fixture) return sendError(res, 404, null, 'invalid_request', false, { message: `没有 fixture：${name}` });
      const paragraphs = fixture.text.split('\n').filter(Boolean).map((t, i) => ({ id: `P${i + 1}`, text: t }));
      try {
        let raw = await provider.invoke({ paragraphs, locale: 'zh-CN', timeZone: 'Asia/Shanghai', sentAt: null });
        if (typeof raw === 'string') raw = JSON.parse(raw);
        if (fault === 'bad_quote') for (const a of raw.actions ?? []) if (a.action?.evidence) a.action.evidence.quote = '这句引文在原段落中不存在';
        const verified = verifyResult(raw, paragraphs);
        if (!verified.ok) return sendError(res, 502, null, 'provider_error', true, { message: verified.message });
        return send(res, 200, {
          _demo: { fixture: name, fault: fault || 'none', paragraphs },
          ...verified,
          modelVersion: provider.modelVersion,
          templateVersion: provider.templateVersion,
        });
      } catch (e) {
        return sendError(res, 502, null, 'provider_error', true, { message: e.message });
      }
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/mail-analysis') {
      return handleAnalysis(req, res, String(fault));
    }
    sendError(res, 404, null, 'invalid_request', false, { message: '未知路由' });
  });
}

if (process.argv[1] && import.meta.url === new URL('file:///' + process.argv[1].replace(/\\/g, '/')).href) {
  createServer().listen(PORT, () => {
    console.log(`MailPet analysis service (${provider.name}) on http://localhost:${PORT}`);
    console.log(`fault injection: X-Fault: invalid_json | bad_quote | rate_limited | provider_error | timeout`);
  });
}
