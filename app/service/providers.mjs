/**
 * M5 · 模型调用（详细设计 §3）
 * Provider 接口：invoke(request) → 模型原始输出（未核验）。核验由 M6 负责。
 * 禁用工具调用；模型只接收选段文本，不接收令牌或账号标识。
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(__dirname, '..', 'data', 'fixtures');
const TIMEOUT_MS = 20000;

export class NoFixtureError extends Error {
  constructor() {
    super('未匹配到 fixture：段落文本与 app/data/fixtures/ 下任一样本不符（mock 只返回已标注样本）');
  }
}

/** 剥掉 gold 里的核验结论（start/end/check），只留 paragraphId+quote —— 位置必须由 M6 重算 */
function toRawModelJson(fixture) {
  const raw = JSON.parse(JSON.stringify(fixture.gold));
  delete raw._comment;
  const strip = (f) => {
    if (f && f.evidence && typeof f.evidence === 'object') {
      f.evidence = { paragraphId: f.evidence.paragraphId, quote: f.evidence.quote };
    }
  };
  for (const s of raw.summary ?? []) strip(s.text);
  strip(raw.classification?.reason);
  for (const a of raw.actions ?? []) {
    delete a.actionId; // actionId 由服务端分配
    for (const k of ['action', 'owner', 'dueRaw']) strip(a[k]);
  }
  return raw;
}

/** 公共样本加载：demo 路由在真实模式下也需要样本文本作为输入 */
export function loadFixtures() {
  const fixtures = [];
  for (const d of fs.readdirSync(FIXTURES_DIR, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const base = path.join(FIXTURES_DIR, d.name);
    const gold = path.join(base, 'gold.json');
    const text = path.join(base, '原文.txt');
    const selection = path.join(base, '选段.txt');
    if (fs.existsSync(gold) && fs.existsSync(text)) {
      fixtures.push({
        name: d.name,
        gold: JSON.parse(fs.readFileSync(gold, 'utf8')),
        text: fs.readFileSync(text, 'utf8').replace(/\r\n/g, '\n').trim(),
        selection: fs.existsSync(selection)
          ? fs.readFileSync(selection, 'utf8').replace(/\r\n/g, '\n').trim()
          : undefined,
      });
    }
  }
  fixtures.sort((a, b) => (a.name === 'fixture-0' ? -1 : b.name === 'fixture-0' ? 1 : 0));
  return fixtures;
}

export class MockProvider {
  constructor() {
    this.modelVersion = 'mock';
    this.templateVersion = 'mock-v0';
    this.name = 'mock';
    this.fixtures = loadFixtures();
  }

  async invoke(request) {
    const text = request.paragraphs.map((p) => p.text).join('\n').trim();
    const fixture = this.fixtures.find((f) => f.text === text) ??
      this.fixtures.find((f) => f.selection === text);
    if (!fixture) throw new NoFixtureError();
    return toRawModelJson(fixture);
  }
}

/**
 * 百炼（DashScope 兼容模式）Provider —— M5 真实路径。
 * 需要环境变量：DASHSCOPE_API_KEY（必填）、DASHSCOPE_MODEL（默认 qwen-plus）、
 * DASHSCOPE_BASE_URL（默认兼容模式端点）。Key 由服务端保管，客户端无法指定供应商地址。
 */
export class BailianProvider {
  constructor(env = process.env) {
    this.apiKey = env.DASHSCOPE_API_KEY;
    this.baseUrl = env.DASHSCOPE_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1';
    this.model = env.DASHSCOPE_MODEL || 'qwen-plus';
    this.modelVersion = this.model;
    this.templateVersion = env.TEMPLATE_VERSION || 't0';
    this.name = 'bailian';
    if (!this.apiKey) throw new Error('MOCK=0 需要配置 DASHSCOPE_API_KEY');
  }

  async invoke(request) {
    const system = [
      '你是邮件分析助手。只输出一个 JSON 对象，不输出任何其他文字。',
      '结构：{"summary":[{"text":{"value":..,"evidence":{"paragraphId":..,"quote":..}}}],',
      '"classification":{"value":"action_required|info_only|needs_review","reason":{"value":..,"evidence":{..}}},',
      '"actions":[{"action":{"value":..,"evidence":{..}},"owner":{"value":..,"evidence":{..}},"dueRaw":{"value":..,"evidence":{..}}}]}',
      '每个字段的 evidence 必须逐字引用 paragraphId 对应段落的原文；字段缺失时 value 为 null、evidence 为 null。',
    ].join('\n');
    const user = JSON.stringify({
      locale: request.locale,
      timeZone: request.timeZone,
      sentAt: request.sentAt,
      paragraphs: request.paragraphs,
    });

    let res;
    try {
      res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      if (e.name === 'TimeoutError' || e.name === 'AbortError') {
        const err = new Error('模型调用超时'); err.code = 'timeout'; throw err;
      }
      const err = new Error(`模型调用失败：${e.message}`); err.code = 'provider_error'; throw err;
    }
    if (res.status === 429) {
      const err = new Error('模型限流'); err.code = 'rate_limited'; err.retryAfter = res.headers.get('retry-after') || '30'; throw err;
    }
    if (!res.ok) {
      const err = new Error(`模型供应商返回 ${res.status}`); err.code = 'provider_error'; throw err;
    }
    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content : JSON.stringify(content);
  }
}

export function createProvider(env = process.env) {
  return env.MOCK === '0' ? new BailianProvider(env) : new MockProvider();
}
