import assert from "node:assert/strict";
import test from "node:test";
import { createAccess, prepareSelection, readMail } from "./access.mjs";
const meta = { accountId: "alice", mailId: "a", locale: "zh-CN", timeZone: "Asia/Shanghai", sentAt: null };
const mail = readMail(meta, "第一段\r\n\r\n📌 第二段\r\n--\r\n签名");
const pick = m => prepareSelection(m, new Map());
test("预览按原顺序保留编辑和空格，排除签名，偏移指向原文", () => {
  const edited = prepareSelection(mail, new Map([["P1",{selected:false,text:"第一段"}],["P2",{selected:true,text:" 修改后 "}]]));
  assert.deepEqual(edited.paragraphs,[{id:"P2",text:" 修改后 "}]);
  const original = edited.originals.get("P2");
  assert.equal(mail.body.slice(original.start,original.end),"📌 第二段");
  assert.equal(original.edited,true);
  assert.deepEqual(pick(mail).paragraphs.map(p => p.id),["P1","P2"]);
});
test("只发送预览文本，并拒绝错误响应关联", async () => {
  const selection = prepareSelection(mail, new Map([["P1",{selected:false,text:""}]]));
  const access = createAccess("local", async (_url, init) => {
    const request = JSON.parse(init.body);
    assert.deepEqual(request.paragraphs,selection.paragraphs);
    assert.equal(Object.hasOwn(request,"body"),false);
    assert.equal(init.headers.Authorization,"Bearer dev-token");
    return Response.json({...request, selectionHash:"stale"});
  });
  access.setMail(mail);
  await assert.rejects(access.analyzeSelection(selection),/过期/);
});
for (const change of ["换信再切回","换账号","编辑选段"]) {
  test(change + "后迟到的回包作废",async () => {
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    const access = createAccess("local",async (_url, init) => {
      started.resolve();
      await release.promise;
      return Response.json(JSON.parse(init.body));
    });
    access.setMail(mail);
    const waiting = access.analyzeSelection(pick(mail));
    await started.promise;
    if (change === "编辑选段") access.invalidate();
    else if (change === "换账号") access.setMail({...mail,accountId:"bob"});
    else {
      access.setMail({...mail,mailId:"b"});
      access.setMail(mail);
    }
    release.resolve();
    assert.equal(await waiting,null);
  });
}
