export function readMail(metadata, source) {
  const body = source.replace(/\r\n?/g, "\n");
  const paragraphs = [];
  let quotedTail = false;
  for (const match of body.matchAll(/[^\n]+/g)) {
    const text = match[0];
    if (!text.trim()) continue;
    if (/^\s*(?:--\s*$|[-—]+\s*(?:原始邮件|Original Message)|On .+ wrote:|在.+写道[：:]|旧通知[：:])/i.test(text)) quotedTail = true;
    paragraphs.push({
      id: "P" + (paragraphs.length + 1), text, start: match.index,
      end: match.index + text.length, selected: !quotedTail && !/^\s*>/.test(text),
    });
  }
  return { ...metadata, body, paragraphs };
}

export function prepareSelection(mail, edits) {
  const paragraphs = [];
  const originals = new Map();
  for (const p of mail.paragraphs) {
    const draft = edits.get(p.id) ?? p;
    if (!draft.selected || !draft.text.trim()) continue;
    paragraphs.push(Object.freeze({ id: p.id, text: draft.text }));
    originals.set(p.id, { start: p.start, end: p.end, text: p.text, edited: draft.text !== p.text });
  }
  return { mail, paragraphs: Object.freeze(paragraphs), originals };
}

async function digest(text) {
  const data = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(data), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function createAccess(endpoint, send = fetch) {
  let currentMail;
  let revision = 0;
  let active;
  const listeners = new Set();
  function invalidate() {
    revision++;
    active?.abort();
    active = undefined;
  }
  function setMail(mail) {
    invalidate();
    currentMail = mail;
    for (const listener of listeners) listener(mail);
  }
  async function analyzeSelection(selection) {
    if (selection.mail !== currentMail || !currentMail) throw new Error("邮件已切换，请重新预览。");
    const { mail, paragraphs } = selection;
    if (!paragraphs.length) throw new Error("请至少选择一段非空正文。");
    if (paragraphs.length > 30 || paragraphs.reduce((n,p) => n + [...p.text].length, 0) > 12000)
      throw new Error("请选择最多 30 段、共 12000 字以内的正文。");
    invalidate();
    const version = revision;
    const controller = new AbortController();
    active = controller;
    const timeout = AbortSignal.timeout(20000);
    try {
      const [bodyVersion, selectionHash] = await Promise.all([
        digest(mail.body), digest(JSON.stringify(paragraphs.map(p => [p.id, p.text]))),
      ]);
      if (version !== revision) return null;
      const requestId = crypto.randomUUID();
      const response = await send(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer dev-token" },
        signal: AbortSignal.any([controller.signal, timeout]),
        body: JSON.stringify({ requestId, bodyVersion, selectionHash, paragraphs,
          locale: mail.locale, timeZone: mail.timeZone, sentAt: mail.sentAt ?? null }),
      });
      if (!response.ok) {
        const info = await response.json();
        if (info.message?.includes("fixture")) throw new Error("本地模拟服务没有这组选段的样例。可打开「初稿提交提醒」，按默认选段试用。");
        throw new Error(`分析失败（${response.status}）` + (info.retryAfterSeconds ? `，请在 ${info.retryAfterSeconds} 秒后重试。` : "，请检查后重试。"));
      }
      const result = await response.json();
      if (version !== revision) return null;
      if (result.requestId !== requestId || result.bodyVersion !== bodyVersion || result.selectionHash !== selectionHash)
        throw new Error("返回内容已过期，请重新分析。");
      return result;
    } catch (error) {
      if (version !== revision) return null;
      if (timeout.aborted) throw new Error("分析超时，请重试。");
      throw error;
    } finally {
      if (active === controller) active = undefined;
    }
  }
  return {
    setMail, invalidate, analyzeSelection, getCurrentMail: () => currentMail,
    getAccountContext: () => currentMail?.accountId,
    onMailChanged(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}
