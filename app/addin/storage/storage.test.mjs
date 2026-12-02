import assert from "node:assert/strict";
import { test } from "node:test";
import inbox from "../../data/demo-inbox.json" with { type: "json" };
import gold from "../../data/fixtures/demo-group/gold.json" with { type: "json" };
import { createStorage, StorageConflict } from "./index.ts";

const [aliceId, bobId] = inbox.accounts.map(({ accountId }) => accountId);
const demoMail = inbox.mails.find(({ fixtureId }) => fixtureId === "demo-group");
const mail = {
  mailKey: `virtual:${demoMail.mailId}`, sender: demoMail.sender, subject: demoMail.subject,
  projectTags: [], analysisClassification: gold.classification.value,
};
const candidate = { ...gold.actions[0], candidateId: "demo-group:a1", mailKey: mail.mailKey };
const now = Date.parse("2026-12-02T08:00:00+08:00");
const draft = {
  candidateId: candidate.candidateId, title: candidate.action.value, owner: candidate.owner.value,
  status: "pending", due: { precision: "none" }, reminderAt: now,
};

async function setup() {
  const namespace = crypto.randomUUID();
  const storage = createStorage(indexedDB, namespace);
  const alice = storage.bindAccount(aliceId);
  const bob = storage.bindAccount(bobId);
  await alice.saveAnalysis(mail, [candidate]);
  return { storage, alice, bob, namespace };
}

test("两个账号可以使用相同的邮件与候选 ID，数据和清除操作各自独立", async () => {
  const { alice, bob, storage, namespace } = await setup();
  assert.deepEqual(await bob.getMailSnapshot(), { mails: [], candidates: [] });
  await bob.saveAnalysis(mail, [candidate]);
  await alice.saveTask(draft);
  assert.deepEqual(await bob.getTasks(), []);
  const reopened = createStorage(indexedDB, namespace).bindAccount(aliceId);
  assert.equal((await reopened.getTasks()).length, 1);
  await storage.clearAccount(aliceId);
  assert.deepEqual(await reopened.getMailSnapshot(), { mails: [], candidates: [] });
  assert.deepEqual(await alice.getTasks(), []);
  assert.equal((await bob.getMailSnapshot()).mails.length, 1);
});

test("并发重试只建一条任务并拒绝过期任务修订", async () => {
  const { alice } = await setup();
  const [first, retry] = await Promise.all([alice.saveTask(draft), alice.saveTask(draft)]);
  assert.equal(retry.taskId, first.taskId);
  assert.equal((await alice.getTasks()).length, 1);
  const changed = await alice.updateTask(first.taskId, { status: "waiting" }, first.revision);
  assert.equal(changed.revision, first.revision + 1);
  await assert.rejects(alice.updateTask(first.taskId, { title: "过期草稿" }, first.revision), StorageConflict);
  assert.equal((await alice.getTasks())[0].title, draft.title);
});

test("第二项候选保存失败会回滚邮件和先写入的候选，保留调用方草稿", async () => {
  const { alice } = await setup();
  const before = await alice.getMailSnapshot();
  const valid = { ...candidate, candidateId: "new-candidate" };
  const invalid = { ...candidate, mailKey: "virtual:other" };
  await assert.rejects(alice.saveAnalysis({ ...mail, subject: "改版" }, [valid, invalid]), StorageConflict);
  assert.deepEqual(await alice.getMailSnapshot(), before);
  assert.equal(valid.candidateId, "new-candidate");
});

test("到期提醒按版本去重，改期与完成后隐藏旧提醒", async () => {
  const { alice } = await setup();
  const task = await alice.saveTask(draft);
  assert.deepEqual(await alice.getDueTasks(now), [task]);
  const reminder = { taskId: task.taskId, reminderVersion: task.reminderVersion, triggeredAt: now };
  assert.deepEqual(await Promise.all([alice.saveReminder(reminder), alice.saveReminder(reminder)]), [reminder, reminder]);
  assert.deepEqual(await alice.getReminders(), [reminder]);
  assert.deepEqual(await alice.getDueTasks(now), []);
  const moved = await alice.updateTask(task.taskId, { reminderAt: now + 1000 }, task.revision);
  assert.deepEqual(await alice.getReminders(), []);
  await assert.rejects(alice.saveReminder(reminder), StorageConflict);
  assert.deepEqual(await alice.getDueTasks(now + 1000), [moved]);
  await alice.updateTask(task.taskId, { status: "completed" }, moved.revision);
  assert.deepEqual(await alice.getDueTasks(now + 1000), []);
});

test("规则提交核对样本与版本，失效预览和有错误的变更集不会落库", async () => {
  const { alice } = await setup();
  const stale = await alice.getRuleSnapshot();
  await alice.saveAnalysis(mail, [candidate]);
  await assert.rejects(alice.commitRuleChanges({}, stale.versions), StorageConflict);
  const before = await alice.getRuleSnapshot();
  const rule = {
    ruleId: "rule-1", scope: "sender", match: mail.sender,
    classification: "info_only", status: "enabled", enabledOrder: 1,
  };
  await assert.rejects(alice.commitRuleChanges({
    rules: [rule], mails: [{ mailKey: "virtual:missing", classification: "info_only", source: "rule" }],
  }, before.versions), StorageConflict);
  assert.deepEqual(await alice.getRuleSnapshot(), before);
  await alice.commitRuleChanges({
    rules: [rule], mails: [{ mailKey: mail.mailKey, classification: "info_only", source: "rule", sourceRuleId: rule.ruleId }],
  }, before.versions);
  const after = await alice.getRuleSnapshot();
  assert.equal(after.mails[0].sourceRuleId, rule.ruleId);
  assert.equal(after.changes[0].before.mails[0].classification, "action_required");
  assert.equal(after.versions.ruleRevision, 1);
  await assert.rejects(alice.commitRuleChanges({}, before.versions), StorageConflict);
});

test("标签名在账号内唯一", async () => {
  const { alice, bob } = await setup();
  const tag = await alice.addTag(" HCI ");
  await assert.rejects(alice.addTag("HCI"), { name: "ConstraintError" });
  assert.deepEqual(await alice.getTags(), [tag]);
  assert.equal((await bob.addTag("HCI")).name, "HCI");
});
