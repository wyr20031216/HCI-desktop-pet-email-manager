import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const files = new Map([
  ["/", ["inbox.html", "text/html"]],
  ["/inbox.html", ["inbox.html", "text/html"]],
  ["/inbox.css", ["inbox.css", "text/css"]],
  ["/inbox.mjs", ["inbox.mjs", "text/javascript"]],
  ["/mailbox-state.mjs", ["mailbox-state.mjs", "text/javascript"]],
  ["/access.mjs", ["../addin/access/access.mjs", "text/javascript"]],
  ["/demo-inbox.json", ["demo-inbox.json", "application/json"]],
]);

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
    const fixture = /^\/fixtures\/([a-z0-9-]+)\/原文\.txt$/.exec(pathname);
    const file = files.get(pathname) ?? (fixture ? [`fixtures/${fixture[1]}/原文.txt`, "text/plain"] : null);
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    const [path, type] = file;
    const data = await readFile(new URL(path, import.meta.url));
    response.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" });
    response.end(request.method === "HEAD" ? undefined : data);
  } catch (error) {
    const status = error instanceof URIError ? 400 : error.code === "ENOENT" ? 404 : 500;
    response.writeHead(status).end();
  }
});

const port = Number(process.env.MAILPET_INBOX_PORT ?? 4173);
server.listen(port, "127.0.0.1", () => {
  console.log(`MailPet 虚拟邮箱 http://127.0.0.1:${server.address().port}/`);
});
