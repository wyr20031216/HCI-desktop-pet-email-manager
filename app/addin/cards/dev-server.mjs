import http from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { stripTypeScriptTypes } from "node:module";

process.env.MOCK = "1";
process.env.AUTH_STRICT = "0";
const { createServer } = await import("../../service/mock.mjs");
const api = createServer();
api.listen(0, "127.0.0.1");
await once(api, "listening");
const endpoint = `http://127.0.0.1:${api.address().port}/api/v1/mail-analysis`;

const typeScriptModules = [
  "dev.ts",
  "index.ts",
  "contracts.ts",
  "dates.ts",
  "evidence.ts",
  "memory-storage.ts",
  "pages.ts",
  "reminders.ts",
  "task-service.ts",
];

const web = http.createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (req.method !== "GET") return res.writeHead(405, { Allow: "GET" }).end();
    if (path === "/runtime.json") {
      return res
        .writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
        .end(JSON.stringify({ endpoint }));
    }
    if (path === "/access/access.mjs") {
      const body = await readFile(new URL("../access/access.mjs", import.meta.url));
      return res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" })
        .end(body);
    }
    if (path === "/" || path === "/dev.html") {
      const body = await readFile(new URL("./dev.html", import.meta.url));
      return res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
        .end(body);
    }
    if (path === "/styles.css") {
      const body = await readFile(new URL("./styles.css", import.meta.url));
      return res
        .writeHead(200, { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-store" })
        .end(body);
    }
    if (typeScriptModules.includes(path.slice(1))) {
      const body = await readFile(new URL(`.${path}`, import.meta.url), "utf8");
      return res
        .writeHead(200, {
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": "no-store",
        })
        .end(stripTypeScriptTypes(body, { mode: "transform" }));
    }
    const fixture = /^\/fixture\/([a-z0-9-]+)$/.exec(path);
    if (fixture) {
      const body = await readFile(
        new URL(`../../data/fixtures/${fixture[1]}/原文.txt`, import.meta.url),
      );
      return res
        .writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" })
        .end(body);
    }
    return res.writeHead(404).end();
  } catch (error) {
    res.writeHead(error.code === "ENOENT" ? 404 : 500).end();
  }
});

web.on("error", (error) => {
  console.error("人4开发页启动失败：", error.message);
  api.close();
  process.exitCode = 1;
});

web.listen(Number(process.env.MAILPET_CARDS_PORT ?? 4175), "127.0.0.1", () => {
  console.log(`MailPet 人4开发页 http://127.0.0.1:${web.address().port}/`);
});
