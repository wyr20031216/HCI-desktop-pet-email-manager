#!/usr/bin/env node
/**
 * MailPet mock 分析服务（PHASE0.md 规格 · 人1 的 D1–D2 交付物）
 * 零依赖，Node >= 18。默认 mock 模式；MOCK=0 预留给真实 provider（M5，BailianProvider）。
 * 故障注入：请求头 X-Fault 或查询参数 ?fail=
 *   invalid_json | bad_quote | rate_limited | provider_error | timeout
 */
import http from 'node:http';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const FIXTURES_DIR = path.resolve(__dirname, '..', 'data', 'fixtures');
const LIMITS = { maxParagraphs: 30, maxCodePoints: 12000, requestTimeoutMs: 20000 };

// ---------- selectionHash：无额外空白 UTF-8 JSON 数组 [[id,text],...] 的 SHA-256 ----------
export function computeSelectionHash(paragraphs) {
  const json = JSON.stringify(paragraphs.map((p) => [p.id, p.text]));
  return createHash('sha256').update(Buffer.from(json, 'utf8')).digest('hex');
}

// ---------- fixtures ----------
function loadFixtures() {
  const fixtures = [];
  for (const d of fs.readdirSync(FIXTURES_DIR, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const base = path.join(FIXTURES_DIR, d.name);
    const goldPath = path.join(base, 'gold.json');
    const textPath = path.join(base, '原文.txt');
    if (!fs.existsSync(goldPath) || !fs.existsSync(textPath)) continue;
    const gold = JSON.parse(fs.readFileSync(goldPath, 'utf8'));
    const text = fs.readFileSync(textPath, 'utf8').replace(/\r\n/g, '\n').trim();
    fixtures.push({ name: d.name, gold, text });
  }
  fixtures.sort((a, b) => (a.name === 'fixture-0' ? -1 : b.name === 'fixture-0' ? 1 : 0));
  return fixtures;
}

const FIXTURES = loadFixtures();

function matchFixture(paragraphs) {
  const text = paragraphs.map((p) => p.text).join('\n').trim();
  return FIXTURES.find((f) => f.text === text);
}

// ---------- 校验 ----------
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
    if (!p || typeof p.id !== 'string' || !p.id || typeof p.text !== 'string' || !p.text)
      return '段号与文本均不得为空';
    if (ids.has(p.id)) return `段号重复：${p.id}`;
    ids.add(p.id);
    codePoints += Array.from(p.text).length;
  }
  if (codePoints > LIMITS.maxCodePoints) return `超过 ${LIMITS.maxCodePoints} 码点上限`;
  if (!req.locale || !req.timeZone) return 'locale 与 timeZone 必填';
  return null;
}

// ---------- 响应工具 ----------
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

// ---------- 处理一次分析请求 ----------
function handleAnalysis(req, res, fault) {
  let chunks = '';
  req.on('data', (c) => (chunks += c));
  req.on('end', () => {
    let body;
    try {
      body = JSON.parse(chunks);
    } catch {
      return sendError(res, 400, null, 'invalid_request', false, { message: '请求体不是合法 JSON' });
    }
    const invalid = validateRequest(body);
    if (invalid) return sendError(res, 400, body.requestId, 'invalid_request', false, { message: invalid });

    // selectionHash 服务端重算核对（契约 §0.1）
    const expected = computeSelectionHash(body.paragraphs);
    if (body.selectionHash !== expected) {
      return sendError(res, 400, body.requestId, 'invalid_request', false, {
        message: 'selectionHash 与服务端重算不一致',
        devExpectedSelectionHash: expected,
      });
    }

    const fixture = matchFixture(body.paragraphs);
    if (!fixture) {
      return sendError(res, 400, body.requestId, 'invalid_request', false, {
        message: '未匹配到 fixture：段落文本与 app/data/fixtures/ 下任一样本不符（mock 只返回已标注样本）',
      });
    }

    // 故障注入（任何注入均不产生任务）
    if (fault === 'invalid_json') {
      return send(res, 200, '{"broken":', { 'X-Mock-Fault': 'invalid_json' });
    }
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
    if (fault === 'bad_quote') {
      const bad = structuredClone(fixture.gold);
      delete bad._comment;
      for (const a of bad.actions ?? []) {
        a.action.check = 'unverified';
        a.action.evidence = null;
      }
      return send(res, 200, { ...bad, ...echo(body), modelVersion: 'mock', templateVersion: 'mock-v0' }, { 'X-Mock-Fault': 'bad_quote' });
    }

    // 正常返回：gold 内容 + 回送字段（requestId/bodyVersion/selectionHash 原样回传）
    const gold = structuredClone(fixture.gold);
    delete gold._comment;
    send(res, 200, { ...gold, ...echo(body), modelVersion: 'mock', templateVersion: 'mock-v0' });
  });
}

function echo(body) {
  return { requestId: body.requestId, bodyVersion: body.bodyVersion, selectionHash: body.selectionHash };
}

// ---------- server ----------
export function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const fault = req.headers['x-fault'] || url.searchParams.get('fail') || '';
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (req.method === 'GET' && url.pathname === '/') {
      return send(res, 200, { ok: true, mode: 'mock', fixtures: FIXTURES.map((f) => f.name) });
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/mail-analysis') {
      return handleAnalysis(req, res, String(fault));
    }
    sendError(res, 404, null, 'invalid_request', false, { message: '未知路由' });
  });
}

// 直接运行时启动；被 import（测试）时不启动
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, () => {
    console.log(`MailPet mock service listening on http://localhost:${PORT}`);
    console.log(`mode=mock  fixtures=${FIXTURES.map((f) => f.name).join(', ')}`);
    console.log(`fault injection: X-Fault: invalid_json | bad_quote | rate_limited | provider_error | timeout`);
  });
}
