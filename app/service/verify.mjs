/**
 * M6 · 结果核验（详细设计 §4）
 * 结构检查 + 引文定位算法。纯函数，无 IO。
 * 偏移按 UTF-16 代码单元（与 JS indexOf/length 一致）；引文长度限额按 Unicode 码点。
 */
export const VLIMITS = { maxActions: 20, maxQuoteCodePoints: 500 };

const CLASSIFICATIONS = new Set(['action_required', 'info_only', 'needs_review']);

const codePoints = (s) => Array.from(s).length;

function reject(message) {
  return { ok: false, code: 'provider_error', message }; // 结构错误整份拒绝 → 502
}

/**
 * 对单个字段执行核验。
 * 值为空→missing；无有效段号/引文、无命中或多次命中→unverified；唯一命中→located+[start,end)。
 */
function checkField(field, paraMap) {
  if (!field || field.value == null || field.value === '') {
    return { value: null, evidence: null, check: 'missing' };
  }
  const ev = field.evidence;
  if (!ev || typeof ev.paragraphId !== 'string' || typeof ev.quote !== 'string' || !ev.quote) {
    return { value: field.value, evidence: null, check: 'unverified' };
  }
  if (codePoints(ev.quote) > VLIMITS.maxQuoteCodePoints) {
    throw new Error(`引文超过 ${VLIMITS.maxQuoteCodePoints} 码点上限，整份拒绝`);
  }
  const para = paraMap.get(ev.paragraphId);
  if (!para) return { value: field.value, evidence: null, check: 'unverified' };

  const text = para.text;
  const first = text.indexOf(ev.quote);
  if (first === -1) return { value: field.value, evidence: null, check: 'unverified' };
  const second = text.indexOf(ev.quote, first + 1);
  if (second !== -1) return { value: field.value, evidence: null, check: 'unverified' };

  return {
    value: field.value,
    evidence: { paragraphId: ev.paragraphId, quote: ev.quote, start: first, end: first + ev.quote.length },
    check: 'located',
  };
}

/**
 * verifyResult(raw, paragraphs)
 * raw: 模型原始输出（对象或 JSON 字符串）——evidence 只信 paragraphId+quote，位置一律由本函数重算
 * paragraphs: [{id, text}] 请求提交的选段
 * 返回 {ok:true, summary, classification, actions} 或 {ok:false, code, message}
 */
export function verifyResult(raw, paragraphs) {
  try {
    if (typeof raw === 'string') raw = JSON.parse(raw);
    if (!raw || typeof raw !== 'object') return reject('模型输出不是 JSON 对象');

    const paraMap = new Map(paragraphs.map((p) => [p.id, p]));
    if (!Array.isArray(raw.summary)) return reject('缺少 summary 数组');
    if (!raw.classification || !CLASSIFICATIONS.has(raw.classification.value)) {
      return reject('classification.value 不在枚举内');
    }
    if (!Array.isArray(raw.actions)) return reject('缺少 actions 数组');
    if (raw.actions.length > VLIMITS.maxActions) return reject(`候选事项超过 ${VLIMITS.maxActions} 上限`);

    const summary = raw.summary.map((item) => ({ text: checkField(item.text, paraMap) }));
    const classification = {
      value: raw.classification.value,
      reason: checkField(raw.classification.reason, paraMap),
    };
    const seen = new Set();
    const actions = raw.actions.map((a, i) => {
      let id = typeof a.actionId === 'string' && a.actionId ? a.actionId : `a${i + 1}`;
      while (seen.has(id)) id = id + '_'; // 保证一次结果内唯一
      seen.add(id);
      return { actionId: id, action: checkField(a.action, paraMap), owner: checkField(a.owner, paraMap), dueRaw: checkField(a.dueRaw, paraMap) };
    });

    return { ok: true, summary, classification, actions };
  } catch (e) {
    return reject(`核验失败：${e.message}`);
  }
}
