import './styles.css';

export { classify, classifyHistorical, evaluateChanges, normalizeSender, matches, classificationLabels } from './engine.ts';
export { createRuleService, PreviewExpiredError } from './service.ts';
export type { RuleService } from './service.ts';
export { mountRules, mountValidation } from './pages.ts';
export type * from './types.ts';
