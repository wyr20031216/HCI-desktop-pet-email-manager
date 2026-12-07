import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import inbox from "./demo-inbox.json" with { type: "json" };
import { evaluateResponse, toParagraphs } from "./evaluate.mjs";

async function fixture(id) {
  const location = new URL(`./fixtures/${id}/`, import.meta.url);
  const [source, gold] = await Promise.all([
    readFile(new URL("原文.txt", location), "utf8"),
    readFile(new URL("gold.json", location), "utf8").then(JSON.parse),
  ]);
  return { paragraphs: toParagraphs(source), gold };
}

test("两个虚拟账号的五封邮件都具备可唯一定位的标注证据", async () => {
  const knownAccounts = new Set(inbox.accounts.map(({ accountId }) => accountId));
  for (const mail of inbox.mails) {
    assert.ok(knownAccounts.has(mail.accountId));
    const { paragraphs, gold } = await fixture(mail.fixtureId);
    const score = evaluateResponse(gold, gold, paragraphs);
    assert.equal(score.located, score.populated, mail.fixtureId);
  }
});

const mockUrl = process.env.MAILPET_MOCK_URL;
test("五封开发邮件可以通过现有 Mock 接口", { skip: !mockUrl }, async () => {
  const address = new URL("/api/v1/mail-analysis", mockUrl);
  for (const mail of inbox.mails) {
    const { paragraphs, gold } = await fixture(mail.fixtureId);
    const requestId = randomUUID();
    const bodyVersion = createHash("sha256").update(paragraphs.map(({ text }) => text).join("\n")).digest("hex");
    const selectionHash = createHash("sha256")
      .update(JSON.stringify(paragraphs.map(({ id, text }) => [id, text])))
      .digest("hex");
    const response = await fetch(address, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer dev-token" },
      body: JSON.stringify({
        requestId, bodyVersion, selectionHash, paragraphs,
        locale: mail.locale, timeZone: mail.timeZone, sentAt: mail.sentAt,
      }),
    });
    assert.equal(response.status, 200, mail.fixtureId);
    const result = await response.json();
    assert.equal(result.requestId, requestId);
    assert.deepEqual(result.classification, gold.classification);
    const score = evaluateResponse(gold, result, paragraphs);
    assert.equal(score.matched, score.expected, mail.fixtureId);
    assert.equal(score.matched, score.extracted, mail.fixtureId);
    assert.equal(score.located, score.populated, mail.fixtureId);
  }
});

test("评估按事项一对一计数，错误证据位置不能通过", async () => {
  const { paragraphs, gold } = await fixture("demo-multiple");
  const modelOutput = structuredClone(gold);
  modelOutput.actions[0].action.evidence.start -= 1;
  modelOutput.actions[1] = { ...modelOutput.actions[0], actionId: "duplicate" };
  const score = evaluateResponse(gold, modelOutput, paragraphs);
  assert.equal(score.matched, 1);
  assert.equal(score.expected, 2);
  assert.equal(score.extracted, 2);
  assert.equal(score.located, score.populated - 2);
  assert.deepEqual(score.unmatchedOutput, ["duplicate"]);
  assert.deepEqual(score.unmatchedGold, ["a2"]);
});
