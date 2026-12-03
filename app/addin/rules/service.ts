import { classify, classifyHistorical, makeRow, matches, normalizeCondition, sameDecision, storedDecision, validateClassification } from './engine.ts';
import type { ChangeSet, Classification, Decision, MailRef, Preview, PreviewRow, Reference, Rule, RuleCondition, RuleSnapshot, RulesStorage } from './types.ts';
import { RuleError } from './types.ts';

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function versionsEqual(a: RuleSnapshot['versions'], b: RuleSnapshot['versions']): boolean {
  const keys = Object.keys(a.mailRevisions);
  return a.ruleRevision === b.ruleRevision && keys.length === Object.keys(b.mailRevisions).length &&
    keys.every(key => a.mailRevisions[key] === b.mailRevisions[key]);
}
function mailChange(mailKey: string, decision: Decision) { return { mailKey, ...decision }; }

export class PreviewExpiredError extends RuleError {
  constructor(public readonly replacement?: Preview) {
    super('expired_preview', '数据已变化，旧预览未提交。请检查新预览后再次确认。');
  }
}

export function createRuleService(storage: RulesStorage) {
  let disposed = false;
  let writing = false;
  let generation = 0;
  const previews = new Map<string, Preview>();
  const completed = new Map<string, number>();

  function active() { if (disposed) throw new RuleError('disposed', '账号或页面已切换，请重新打开。'); }
  async function snapshot(): Promise<RuleSnapshot> {
    active(); const result = await storage.getRuleSnapshot(); active(); return result;
  }
  async function write<T>(operation: () => Promise<T>): Promise<T> {
    active();
    if (writing) throw new RuleError('busy', '正在保存，请稍候。');
    writing = true;
    try { return await operation(); } finally { writing = false; }
  }
  function invalidatePreviews() { generation++; previews.clear(); }
  function remember(value: Omit<Preview, 'id'>): Preview {
    const preview = freeze({ id: crypto.randomUUID(), ...value });
    previews.set(preview.id, preview); return preview;
  }
  function selected(snapshot: RuleSnapshot, sample?: readonly string[]) {
    const ids = sample ? [...sample] : snapshot.mails.map(mail => mail.mailKey);
    if (new Set(ids).size !== ids.length) throw new RuleError('invalid_input', '样本邮件不能重复。');
    const mails = new Map(snapshot.mails.map(mail => [mail.mailKey, mail]));
    return ids.map(id => {
      const mail = mails.get(id);
      if (!mail) throw new RuleError('not_found', '样本邮件已不存在，请刷新。');
      return mail;
    });
  }
  async function previewRule(input: RuleCondition, sample?: readonly string[]): Promise<Preview> {
    invalidatePreviews();
    const startGeneration = generation;
    const condition = normalizeCondition(input);
    const frozenSample = sample ? [...sample] : undefined;
    const state = await snapshot();
    if (condition.scope === 'project') {
      const tags = await storage.getTags(); active();
      if (!tags.some(tag => tag.tagId === condition.match)) throw new RuleError('invalid_input', '项目标签不存在，请先建立或选择标签。');
    }
    if (generation !== startGeneration) throw new RuleError('expired_preview', '条件或样本已变化，请重新预览。');
    const maxOrder = Math.max(0, ...state.rules.map(rule => rule.enabledOrder));
    if (!Number.isSafeInteger(maxOrder) || maxOrder >= Number.MAX_SAFE_INTEGER) throw new RuleError('invalid_input', '规则启用序号异常。');
    const rule: Rule = { ...condition, ruleId: crypto.randomUUID(), enabledOrder: maxOrder + 1, status: 'enabled' };
    const reviews = new Map(state.reviews.map(review => [review.mailKey, review]));
    const rows = selected(state, frozenSample).map(mail => {
      const review = reviews.get(mail.mailKey);
      const hit = matches(mail, rule);
      const protectedMail = review?.manualOverride != null || mail.source === 'manual';
      const after = hit && !protectedMail ? classifyHistorical(mail, [...state.rules, rule], review) : storedDecision(mail);
      const reason = !hit ? '范围未命中，作为对照' : protectedMail ? '命中范围，保留单封人工判断' :
        after.sourceRuleId === rule.ruleId ? `命中${rule.scope === 'sender' ? '发件人邮箱' : '项目标签'}：${rule.match}` : '命中范围，由更高优先级规则决定';
      return makeRow(mail, after, hit, reason, review);
    });
    return remember({ kind: 'apply', rule, sampleIds: rows.map(row => row.mailKey), versions: state.versions, rows,
      controlMailKey: rows.find(row => !row.matched)?.mailKey ?? null,
      allMatched: rows.length > 0 && rows.every(row => row.matched) });
  }

  async function correctMail(mailKey: string, classification: Classification) {
    validateClassification(classification);
    return write(async () => {
      const state = await snapshot();
      if (!state.mails.some(mail => mail.mailKey === mailKey)) throw new RuleError('not_found', '邮件不存在。');
      const review = state.reviews.find(review => review.mailKey === mailKey);
      const result = await storage.commitRuleChanges({
        reviews: [{ ...review, mailKey, manualOverride: classification }],
        mails: [mailChange(mailKey, { classification, source: 'manual' })],
      }, state.versions);
      invalidatePreviews(); return result;
    });
  }

  async function pauseRule(ruleId: string) {
    return write(async () => {
      const state = await snapshot();
      const rule = state.rules.find(rule => rule.ruleId === ruleId);
      if (!rule) throw new RuleError('not_found', '规则不存在。');
      if (rule.status !== 'enabled') return state.versions.ruleRevision;
      const result = await storage.commitRuleChanges({ rules: [{ ...rule, status: 'paused' }] }, state.versions);
      invalidatePreviews(); return result;
    });
  }

  async function previewUndo(ruleId: string): Promise<Preview> {
    invalidatePreviews();
    const startGeneration = generation;
    const state = await snapshot();
    if (generation !== startGeneration) throw new RuleError('expired_preview', '数据已变化，请重新预览。');
    const rule = state.rules.find(rule => rule.ruleId === ruleId);
    if (!rule) throw new RuleError('not_found', '规则不存在。');
    // Latest write attributed to this version, including restoration by another undo.
    const impacts = new Map<string, { before: MailRef; writtenRevision: number }>();
    for (const change of [...state.changes].sort((a, b) => a.revision - b.revision)) {
      const beforeByKey = new Map(change.before.mails.map(mail => [mail.mailKey, mail]));
      for (const after of change.after.mails ?? []) {
        if (after.source === 'rule' && after.sourceRuleId === ruleId) {
          const before = beforeByKey.get(after.mailKey);
          if (before) impacts.set(after.mailKey, { before, writtenRevision: before.revision + 1 });
        }
      }
    }
    const remaining = state.rules.filter(other => other.ruleId !== ruleId);
    const mailsByKey = new Map(state.mails.map(mail => [mail.mailKey, mail]));
    const reviewsByKey = new Map(state.reviews.map(review => [review.mailKey, review]));
    const rows: PreviewRow[] = [];
    for (const [mailKey, impact] of impacts) {
      const mail = mailsByKey.get(mailKey);
      const review = reviewsByKey.get(mailKey);
      if (!mail) {
        rows.push({ ...makeRow(impact.before, storedDecision(impact.before), true, '邮件已不存在，跳过'), skipReason: 'missing' });
        continue;
      }
      const skipReason = review?.manualOverride != null || mail.source === 'manual' ? 'manual' :
        mail.source !== 'rule' || mail.sourceRuleId !== ruleId ? 'taken_over' :
        mail.revision !== impact.writtenRevision ? 'revision_changed' : undefined;
      let after = storedDecision(mail);
      if (!skipReason && rule.status !== 'revoked') {
        const previous = impact.before;
        const priorRule = remaining.find(other => other.ruleId === previous.sourceRuleId);
        const restorePrevious = previous.source === 'analysis' ||
          (previous.source === 'rule' && priorRule && priorRule.status !== 'revoked' && matches(mail, priorRule));
        after = restorePrevious ? storedDecision(previous) : classify(mail, remaining, review);
        // A previous write of the same version is not a valid rollback target.
        if (after.sourceRuleId === ruleId) after = classify(mail, remaining, review);
      }
      const messages = { manual: '人工已修改，跳过', taken_over: '其他来源已接管，跳过', revision_changed: '邮件修订已变化，跳过' };
      const row = makeRow(mail, after, true,
        skipReason ? messages[skipReason] : rule.status === 'revoked' ? '本版本已撤销，无需重复修改' : '恢复原判断；原规则已撤销时按剩余规则重算', review);
      rows.push({ ...row, skipReason });
    }
    return remember({ kind: 'undo', rule, sampleIds: rows.map(row => row.mailKey), versions: state.versions, rows,
      controlMailKey: null, allMatched: false });
  }

  async function commitPreview(preview: Preview, kind: Preview['kind']) {
    active();
    if (preview.kind !== kind) throw new PreviewExpiredError();
    if (completed.has(preview.id)) return completed.get(preview.id)!;
    if (previews.get(preview.id) !== preview || preview.kind !== kind) throw new PreviewExpiredError();
    return write(async () => {
      const state = await snapshot();
      async function expired(): Promise<never> {
        invalidatePreviews();
        let replacement: Preview | undefined;
        try {
          const fresh = await snapshot();
          replacement = kind === 'apply' ? await previewRule(preview.rule,
            preview.sampleIds.filter(id => fresh.mails.some(mail => mail.mailKey === id))) : await previewUndo(preview.rule.ruleId);
        } catch { /* A deleted rule/tag still leaves the draft available in the UI. */ }
        throw new PreviewExpiredError(replacement);
      }
      if (previews.get(preview.id) !== preview || !versionsEqual(state.versions, preview.versions)) return expired();
      const current = state.rules.find(rule => rule.ruleId === preview.rule.ruleId);
      if (kind === 'undo' && current?.status === 'revoked') {
        completed.set(preview.id, state.versions.ruleRevision); return state.versions.ruleRevision;
      }
      const changes: ChangeSet = {
        rules: [{ ...preview.rule, status: kind === 'undo' ? 'revoked' : 'enabled' }],
        mails: preview.rows.filter(row => !row.skipReason && (row.classificationChanged || row.sourceChanged))
          .map(row => mailChange(row.mailKey, row.after)),
      };
      let revision: number;
      try { revision = await storage.commitRuleChanges(changes, preview.versions); }
      catch (error) {
        // M9 currently has no stable error code/name. Re-read versions instead of
        // relying on instanceof across modules or constructor names after bundling.
        let changed = false;
        try { changed = !versionsEqual((await snapshot()).versions, preview.versions); } catch { /* Keep the original storage failure. */ }
        if (changed) return expired();
        throw error;
      }
      completed.set(preview.id, revision); invalidatePreviews(); return revision;
    });
  }

  /** Called by M3 after saveAnalysis, before displaying the effective classification. */
  async function processAnalyzedMail(mailKey: string) {
    return write(async () => {
      const state = await snapshot();
      const mail = state.mails.find(mail => mail.mailKey === mailKey);
      if (!mail) throw new RuleError('not_found', '请先保存邮件分析。');
      const review = state.reviews.find(review => review.mailKey === mailKey);
      const decision = review?.manualOverride != null ? classify(mail, state.rules, review) :
        mail.source === 'manual' ? storedDecision(mail) : classify(mail, state.rules, review);
      // Even an unchanged rule source must record this newly analyzed revision.
      const alreadyRecorded = state.changes.some(change => change.after.mails?.some(after =>
        after.mailKey === mailKey && after.sourceRuleId === decision.sourceRuleId && after.source === 'rule' &&
        change.before.mails.some(before => before.mailKey === mailKey && before.revision + 1 === mail.revision)));
      if (!sameDecision(storedDecision(mail), decision) || (decision.source === 'rule' && !alreadyRecorded)) {
        await storage.commitRuleChanges({ mails: [mailChange(mailKey, decision)] }, state.versions);
        invalidatePreviews();
      }
      return decision;
    });
  }

  /** Explicit independent annotation, separate from correcting a displayed classification. */
  async function saveReference(reference: Reference) {
    validateClassification(reference.classification);
    return write(async () => {
      const state = await snapshot();
      const mail = state.mails.find(mail => mail.mailKey === reference.mailKey);
      if (!mail || mail.revision !== reference.mailRevision) throw new PreviewExpiredError();
      const review = state.reviews.find(review => review.mailKey === mail.mailKey);
      const result = await storage.commitRuleChanges({ reviews: [{ ...review, mailKey: mail.mailKey,
        manualOverride: review?.manualOverride ?? null,
        reference: { classification: reference.classification, mailRevision: reference.mailRevision },
      }] }, state.versions);
      invalidatePreviews(); return result;
    });
  }
  return {
    snapshot, correctMail, previewRule, pauseRule, previewUndo, processAnalyzedMail, saveReference,
    applyRule: (preview: Preview) => commitPreview(preview, 'apply'),
    undoRule: (preview: Preview) => commitPreview(preview, 'undo'),
    invalidatePreviews,
    async getTags() { active(); const tags = await storage.getTags(); active(); return tags; },
    async addTag(name: string) { return write(async () => { const tag = await storage.addTag(name); invalidatePreviews(); return tag; }); },
    dispose() { disposed = true; invalidatePreviews(); completed.clear(); },
  };
}
export type RuleService = ReturnType<typeof createRuleService>;
