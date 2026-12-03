import type { Classification, Decision, Evaluation, MailRef, PreviewRow, Reference, Review, Rule, RuleCondition } from './types.ts';
import { RuleError } from './types.ts';

export const classificationLabels: Record<Classification, string> = {
  action_required: '需行动', info_only: '仅供知悉', needs_review: '待核对',
};

export function validateClassification(value: unknown): asserts value is Classification {
  if (typeof value !== 'string' || !Object.hasOwn(classificationLabels, value)) {
    throw new RuleError('invalid_input', '请选择有效的邮件分类。');
  }
}

/** Match a mailbox address, never display names, substrings, or provider aliases. */
export function normalizeSender(value: string): string {
  const address = value.trim().toLowerCase();
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(address)) {
    throw new RuleError('invalid_input', '请输入完整邮箱地址，不含显示名称。');
  }
  return address;
}

export function normalizeCondition(input: RuleCondition): RuleCondition {
  validateClassification(input.classification);
  if (input.scope !== 'sender' && input.scope !== 'project') throw new RuleError('invalid_input', '规则范围无效。');
  const match = input.scope === 'sender' ? normalizeSender(input.match) : input.match.trim();
  if (!match) throw new RuleError('invalid_input', '请先选择或建立项目标签。');
  return { scope: input.scope, match, classification: input.classification };
}

export function matches(mail: Pick<MailRef, 'sender' | 'projectTags'>, rule: Pick<Rule, 'scope' | 'match'>): boolean {
  if (rule.scope === 'project') return mail.projectTags.includes(rule.match);
  try { return normalizeSender(mail.sender) === normalizeSender(rule.match); } catch { return false; }
}

export function storedDecision(mail: MailRef): Decision {
  return { classification: mail.classification, source: mail.source, sourceRuleId: mail.sourceRuleId };
}

/** Prospective, side-effect-free classification. Paused rules never match new mail. */
export function classify(
  mail: Pick<MailRef, 'sender' | 'projectTags'> & { analysisClassification?: Classification | null },
  rules: readonly Rule[], review?: Review,
): Decision {
  if (review?.manualOverride != null) return { classification: review.manualOverride, source: 'manual' };
  for (const scope of ['project', 'sender'] as const) {
    const matching = rules.filter(rule => rule.status === 'enabled' && rule.scope === scope && matches(mail, rule));
    const winner = matching.reduce<Rule | undefined>((best, rule) =>
      !best || rule.enabledOrder > best.enabledOrder ||
      (rule.enabledOrder === best.enabledOrder && rule.ruleId > best.ruleId) ? rule : best, undefined);
    if (winner) return { classification: winner.classification, source: 'rule', sourceRuleId: winner.ruleId };
  }
  return { classification: mail.analysisClassification ?? 'needs_review', source: 'analysis' };
}

/** A paused source remains eligible ONLY for the historical mail it already decided. */
export function classifyHistorical(mail: MailRef, rules: readonly Rule[], review?: Review): Decision {
  return classify(mail, rules.map(rule => rule.ruleId === mail.sourceRuleId && mail.source === 'rule' &&
    rule.status === 'paused' ? { ...rule, status: 'enabled' } : rule), review);
}

export function sameDecision(a: Decision, b: Decision): boolean {
  return a.classification === b.classification && a.source === b.source && a.sourceRuleId === b.sourceRuleId;
}

export function makeRow(mail: MailRef, after: Decision, matched: boolean, reason: string, review?: Review): PreviewRow {
  const before = storedDecision(mail);
  return {
    mailKey: mail.mailKey, subject: mail.subject, mailRevision: mail.revision, matched,
    manualProtected: review?.manualOverride != null || mail.source === 'manual', reason, before, after,
    classificationChanged: before.classification !== after.classification,
    sourceChanged: before.source !== after.source || before.sourceRuleId !== after.sourceRuleId,
  };
}

/** References describe the frozen BEFORE revision; never relabel a reference automatically. */
export function evaluateChanges(changes: readonly PreviewRow[], references: readonly Reference[]): Evaluation {
  const refs = new Map<string, Reference>();
  for (const ref of references) {
    validateClassification(ref.classification);
    if (refs.has(ref.mailKey)) throw new RuleError('invalid_input', '同一邮件不能有多个人工参照。');
    refs.set(ref.mailKey, ref);
  }
  const result: Evaluation = {
    total: changes.length, changed: 0, evaluated: 0, improved: 0, worsened: 0,
    stableCorrect: 0, stableIncorrect: 0, missing: 0, stale: 0, beforeCorrect: 0, afterCorrect: 0,
  };
  for (const row of changes) {
    if (row.classificationChanged) result.changed++;
    const ref = refs.get(row.mailKey);
    if (!ref) { result.missing++; continue; }
    if (ref.mailRevision !== row.mailRevision) { result.stale++; continue; }
    result.evaluated++;
    const before = row.before.classification === ref.classification;
    const after = row.after.classification === ref.classification;
    result.beforeCorrect += Number(before); result.afterCorrect += Number(after);
    if (!before && after) result.improved++;
    else if (before && !after) result.worsened++;
    else if (before) result.stableCorrect++;
    else result.stableIncorrect++;
  }
  return result;
}
