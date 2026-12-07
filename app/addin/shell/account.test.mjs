import test from "node:test";
import assert from "node:assert/strict";
import gold from "../../data/fixtures/demo-group/gold.json" with { type: "json" };
import { createAccountManager } from "./account.mjs";
import { confirmTask, createTaskDraft } from "../cards/task-service.ts";
import { refreshReminders } from "../cards/reminders.ts";

test("重复分析去重，人工分类持久化，切换与清除限于指定账号", async () => {
  const manager = createAccountManager();
  const alice = manager.bind("demo-alice");
  const mail = { accountId: alice.id, mailId: "group", sender: "team@example.test", subject: "分组提交" };
  const active = () => true;
  await Promise.all([manager.save(mail, gold, active), manager.save(mail, gold, active)]);
  const first = await alice.db.getMailSnapshot();
  assert.equal(first.mails.length, 1);
  assert.equal(first.candidates.length, gold.actions.length);
  await alice.rules.correctMail("virtual:group", "info_only");
  await manager.save(mail, gold, active);
  assert.match(await manager.savedLabel(alice, "group"), /仅供知悉（人工纠错）/);
  const queued = manager.save({ ...mail, mailId: "stale" }, gold, active);
  const bob = manager.bind("demo-bob");
  await queued;
  assert.equal((await alice.db.getMailSnapshot()).mails.length, 1);
  assert.equal(await manager.savedLabel(bob, "group"), "");
  await manager.save({ ...mail, accountId: bob.id }, gold, active);
  await manager.clear(alice.id);
  assert.equal((await alice.db.getMailSnapshot()).mails.length, 0);
  assert.match(await manager.savedLabel(bob, "group"), /已保存分类/);
});

test("卡片待办和提醒使用同一账号的持久化存储", async () => {
  const manager = createAccountManager();
  const alice = manager.bind("integration-alice");
  const mail = { accountId: alice.id, mailId: "remind", sender: "team@example.test", subject: "分组提交" };
  await manager.save(mail, gold, () => true);
  const { candidates: [candidate] } = await alice.db.getMailSnapshot();
  const now = Date.parse("2026-12-07T09:00:00+08:00");
  const draft = { ...createTaskDraft(candidate), title: "提交分组名单", ownership: "self", reminderAt: now + 60000 };
  const first = await confirmTask(draft, alice.db, now);
  assert.equal((await confirmTask(draft, alice.db, now)).taskId, first.taskId);

  const reopened = createAccountManager().bind(alice.id);
  const later = now + 60000;
  assert.deepEqual(await reopened.db.getTasks(), [first]);
  assert.equal((await refreshReminders(later, reopened.db)).reminders.length, 1);
  assert.equal((await refreshReminders(later, reopened.db)).reminders.length, 0);
  assert.equal((await reopened.db.getReminders()).length, 1);
  assert.deepEqual(await manager.bind("integration-bob").db.getTasks(), []);
});
