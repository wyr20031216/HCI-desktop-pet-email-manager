import http from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { stripTypeScriptTypes } from "node:module";

// The personal demo always uses the repository's local fixture provider.
process.env.MOCK = "1";
process.env.AUTH_STRICT = "0";
const { createServer } = await import("../../service/mock.mjs");
const api = createServer();
api.listen(0, "127.0.0.1");
await once(api, "listening");
const endpoint = `http://127.0.0.1:${api.address().port}/api/v1/mail-analysis`;

const assets = new Map([
  ["/", ["./index.html", "text/html"]],
  ["/shell.css", ["./shell.css", "text/css"]],
  ["/shell.mjs", ["./shell.mjs", "text/javascript"]],
  ["/access.mjs", ["../access/access.mjs", "text/javascript"]],
  ["/batch.mjs", ["../access/batch.mjs", "text/javascript"]],
  ["/batch-panel.mjs", ["./batch-panel.mjs", "text/javascript"]],
  ["/account.mjs", ["./account.mjs", "text/javascript"]],
  ["/storage/index.ts", ["../storage/index.ts", "text/javascript"]],
  ["/rules/styles.css", ["../rules/styles.css", "text/css"]],
  ["/inbox.json", ["../../data/demo-inbox.json", "application/json"]],
]);
for (const module of ["pages", "service", "engine", "types"]) {
  assets.set(`/rules/${module}.ts`, [`../rules/${module}.ts`, "text/javascript"]);
}
const web = http.createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (req.method !== "GET") return res.writeHead(405, { Allow: "GET" }).end();
    if (path === "/runtime.json") return res.writeHead(200, {"Content-Type":"application/json"}).end(JSON.stringify({ endpoint }));
    const fixture = /^\/mail\/([a-z0-9-]+)$/.exec(path);
    const asset = assets.get(path) ?? (fixture && [`../../data/fixtures/${fixture[1]}/原文.txt`, "text/plain"]);
    if (!asset) return res.writeHead(404).end();
    const data = await readFile(new URL(asset[0], import.meta.url));
    const body = asset[0].endsWith(".ts")
      ? stripTypeScriptTypes(data.toString("utf8"), { mode: "transform" })
      : data;
    res.writeHead(200, { "Content-Type": asset[1] + "; charset=utf-8", "Cache-Control": "no-store" }).end(body);
  } catch (error) {
    res.writeHead(error.code === "ENOENT" ? 404 : 500).end();
  }
});
web.on("error", error => {
  console.error("邮箱启动失败：", error.message);
  api.close();
  process.exitCode = 1;
});
web.listen(Number(process.env.MAILPET_SHELL_PORT ?? 4174), "127.0.0.1", () => {
  console.log(`MailPet 人3虚拟邮箱 http://127.0.0.1:${web.address().port}/`);
});
