import test from "node:test";
import assert from "node:assert/strict";
import { readMail, prepareSelection } from "./access.mjs";
import { createBatch, scanInbox } from "./batch.mjs";

const day = 86_400_000;
const now = Date.UTC(2026, 11, 3);
function mail(id, time = now, accountId = "alice") {
  return readMail({ mailId: String(id), accountId, sentAt: new Date(time).toISOString(),
    locale: "zh-CN", timeZone: "Asia/Shanghai" }, "邮件 " + id);
}
const selections = Array.from({length: 5}, (_, i) => prepareSelection(mail(i), new Map()));

test("只扫描当前账号近七天，按日期倒序并截到 50 封", () => {
  const edge = mail("边界", now - 7 * day);
  const outside = [mail("太早",now - 7 * day - 1), mail("未来",now + 1), mail("他人",now,"bob")];
  assert.deepEqual(scanInbox([edge,...outside], "alice", now), [edge]);
  const many = Array.from({length:60}, (_,i) => mail(i, now - i)).reverse();
  assert.deepEqual(scanInbox(many,"alice",now), many.reverse().slice(0,50));
});

test("拒绝空批次、超出五封、重复邮件和混合账号", () => {
  const batch = createBatch("alice","local",()=>{});
  for (const invalid of [[], [...selections,selections[0]], [selections[0],selections[0]],
    [prepareSelection(mail("b",now,"bob"),new Map())]]) {
    assert.throws(() => batch.analyzeBatch(invalid));
  }
});

test("两槽并发，取消得到 2/1/2；只重试失败项，迟到结果不会污染本批", async () => {
  const calls = [];
  let entries;
  let active = 0, peak = 0;
  const arrived = Array.from({length:6}, () => Promise.withResolvers());
  const batch = createBatch("alice","local", state => { entries = state; }, async (_url, init) => {
    const request = JSON.parse(init.body);
    const gate = Promise.withResolvers();
    calls.push({ request, gate, signal:init.signal });
    peak = Math.max(peak, ++active);
    arrived[calls.length - 1].resolve();
    const ok = await gate.promise;
    active--;
    return ok ? Response.json(request) : Response.json({message:"测试服务失败"},{status:502});
  });
  const first = batch.analyzeBatch(selections);
  await arrived[1].promise;
  calls[0].gate.resolve(true);
  await arrived[2].promise;
  calls[1].gate.resolve(false);
  await arrived[3].promise;
  calls[2].gate.resolve(true);
  await arrived[4].promise;
  assert.equal(peak,2);
  batch.cancelBatch();
  assert.ok(calls[3].signal.aborted && calls[4].signal.aborted);
  assert.deepEqual(entries.map(e=>e.status).sort(),["failed","skipped","skipped","success","success"]);
  const retry = batch.retryFailed(selections.map(s=>s.mail.mailId));
  await arrived[5].promise;
  assert.deepEqual(calls[5].request.paragraphs,calls[1].request.paragraphs);
  assert.notEqual(calls[5].request.requestId,calls[1].request.requestId);
  for (const call of calls.slice(3)) call.gate.resolve(true);
  await Promise.all([first,retry]);
  assert.equal(calls.length,6);
  assert.deepEqual(entries.map(e=>e.status).sort(),["skipped","skipped","success","success","success"]);
});
