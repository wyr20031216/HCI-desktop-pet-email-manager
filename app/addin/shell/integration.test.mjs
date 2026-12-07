import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createAccess, prepareSelection, readMail } from "../access/access.mjs";
import { startShell } from "./dev.mjs";

test("统一入口提供卡片模块，转发邮件默认选段匹配现有 Mock", async context => {
  process.env.MOCK = "1";
  process.env.AUTH_STRICT = "0";
  const { createServer } = await import("../../service/mock.mjs");
  const api = createServer();
  api.listen(0, "127.0.0.1");
  await once(api, "listening");
  context.after(() => api.close());
  const endpoint = `http://127.0.0.1:${api.address().port}/api/v1/mail-analysis`;
  const web = await startShell({ endpoint, mode: "mock", port: 0 });
  context.after(() => web.close());
  const origin = `http://127.0.0.1:${web.address().port}`;

  const runtime = await (await fetch(origin + "/runtime.json")).json();
  assert.deepEqual(runtime, { endpoint, mode: "mock" });
  for (const path of ["/", "/mailbox-state.mjs", "/cards/styles.css", "/cards/pages.ts", "/cards/task-service.ts", "/storage/index.ts", "/rules/pages.ts"]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, path);
    await response.text();
  }
  const inbox = await (await fetch(origin + "/inbox.json")).json();
  const metadata = inbox.mails.find(mail => mail.fixtureId === "demo-forwarded");
  const source = await (await fetch(origin + "/mail/" + metadata.fixtureId)).text();
  const mail = readMail(metadata, source);
  const selection = prepareSelection(mail, new Map());
  assert.deepEqual(selection.paragraphs.map(paragraph => paragraph.id), ["P1"]);
  assert.doesNotMatch(selection.paragraphs[0].text, /旧版报告/);

  const access = createAccess(runtime.endpoint);
  access.setMail(mail);
  const result = await access.analyzeSelection(selection);
  assert.equal(result.classification.value, "info_only");
  assert.equal(result.classification.reason.check, "located");
  assert.deepEqual(result.actions, []);
});
