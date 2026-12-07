import { createStorage } from "../storage/index.ts";
import { createRuleService } from "../rules/service.ts";
import { classificationLabels } from "../rules/engine.ts";

export function virtualMailKey(mailId) {
  return "virtual:" + mailId;
}

// Serialize analysis writes and account clearing. Each operation keeps its original account.
export function createAccountManager() {
  const storage = createStorage();
  let tail = Promise.resolve();
  let current;
  function enqueue(operation) {
    const pending = tail.then(operation);
    tail = pending.catch(() => {});
    return pending;
  }
  function bind(id) {
    current?.rules.dispose();
    const db = storage.bindAccount(id);
    current = { id, db, rules: createRuleService(db) };
    return current;
  }
  function save(mail, result, isCurrent) {
    const session = current;
    if (mail.accountId !== session.id) throw new Error("账号已切换，请重新分析。");
    return enqueue(async () => {
      if (session !== current || !isCurrent()) return;
      const mailKey = virtualMailKey(mail.mailId);
      const snapshot = await session.db.getMailSnapshot();
      if (session !== current || !isCurrent()) return;
      const previous = snapshot.mails.find(item => item.mailKey === mailKey);
      const candidates = result.actions.map(action => ({
        ...action, mailKey,
        candidateId: JSON.stringify([mailKey, result.bodyVersion, result.selectionHash, action.actionId]),
      }));
      await session.db.saveAnalysis({
        mailKey, sender: mail.sender, subject: mail.subject,
        projectTags: previous?.projectTags ?? [], analysisClassification: result.classification.value,
      }, candidates);
      // Finish a committed write for its original account even if navigation changed.
      const processor = createRuleService(session.db);
      try {
        await processor.processAnalyzedMail(mailKey);
      } finally {
        processor.dispose();
      }
    });
  }
  return {
    bind, save,
    clear(id) { return enqueue(() => storage.clearAccount(id)); },
    async savedLabel(session, mailId) {
      await tail;
      const state = await session.db.getMailSnapshot();
      const ref = state.mails.find(item => item.mailKey === virtualMailKey(mailId));
      if (!ref) return "";
      const source = { manual: "人工纠错", rule: "分类规则", analysis: "分析服务" };
      return `已保存分类 · ${classificationLabels[ref.classification]}（${source[ref.source]}）`;
    },
  };
}
