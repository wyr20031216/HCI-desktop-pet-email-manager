import type { Classification } from '../../shared/types.ts';
// Only the existing contract's types are imported. No M9 implementation is imported.
// Move this type import to shared/storage-api.ts when the team publishes it.
import type { AccountStorage, MailRef, Review, Rule, RuleChange, RuleVersions, Tag } from '../storage/storage-api.ts';
export type { Classification, MailRef, Review, Rule, RuleChange, RuleVersions, Tag };

export type RulesStorage = Pick<AccountStorage, 'getRuleSnapshot' | 'commitRuleChanges' | 'getTags' | 'addTag'>;
export type RuleSnapshot = Awaited<ReturnType<RulesStorage['getRuleSnapshot']>>;
export type ChangeSet = Parameters<RulesStorage['commitRuleChanges']>[0];
export type Decision = Pick<MailRef, 'classification' | 'source' | 'sourceRuleId'>;
export type RuleCondition = Pick<Rule, 'scope' | 'match' | 'classification'>;
export interface PreviewRow {
  mailKey: string;
  subject: string;
  mailRevision: number;
  matched: boolean;
  manualProtected: boolean;
  reason: string;
  before: Decision;
  after: Decision;
  classificationChanged: boolean;
  sourceChanged: boolean;
  skipReason?: 'manual' | 'taken_over' | 'revision_changed' | 'missing';
}
export interface Preview {
  readonly id: string;
  readonly kind: 'apply' | 'undo';
  readonly rule: Readonly<Rule>;
  readonly sampleIds: readonly string[];
  readonly versions: RuleVersions;
  readonly rows: readonly PreviewRow[];
  readonly controlMailKey: string | null;
  readonly allMatched: boolean;
}
export interface Reference {
  mailKey: string;
  classification: Classification;
  mailRevision: number;
}
export interface Evaluation {
  total: number;
  changed: number;
  evaluated: number;
  improved: number;
  worsened: number;
  stableCorrect: number;
  stableIncorrect: number;
  missing: number;
  stale: number;
  beforeCorrect: number;
  afterCorrect: number;
}
export interface PageHandle { ready: Promise<void>; refresh(): Promise<void>; dispose(): void }

export class RuleError extends Error {
  constructor(public readonly code: 'invalid_input' | 'expired_preview' | 'disposed' | 'not_found' | 'busy', message: string) {
    super(message); this.name = 'RuleError';
  }
}
