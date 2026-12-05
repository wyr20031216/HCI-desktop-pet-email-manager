import test from "node:test";
import assert from "node:assert/strict";
import gold from "../../data/fixtures/demo-group/gold.json" with { type: "json" };
import { createAccountManager } from "./account.mjs";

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
