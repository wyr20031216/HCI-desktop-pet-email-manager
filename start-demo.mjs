#!/usr/bin/env node
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startShell } from "./app/addin/shell/dev.mjs";

const forceMock = process.argv.includes("--mock");
const envFile = fileURLToPath(new URL(".env", import.meta.url));
if (!forceMock && existsSync(envFile)) process.loadEnvFile(envFile);
const mode = !forceMock && process.env.DASHSCOPE_API_KEY ? "bailian" : "mock";
process.env.MOCK = mode === "bailian" ? "0" : "1";
// This launcher is for local virtual accounts, and binds both servers to loopback.
process.env.AUTH_STRICT = "0";

const { createServer } = await import("./app/service/mock.mjs");
const api = createServer();
let web;
try {
  api.listen(Number(process.env.PORT ?? 8787), "127.0.0.1");
  await once(api, "listening");
  const service = `http://127.0.0.1:${api.address().port}`;
  web = await startShell({ endpoint: service + "/api/v1/mail-analysis", mode });
  const url = `http://127.0.0.1:${web.address().port}/`;
  console.log(`MailPet 演示 ${url}`);
  console.log(`分析服务 ${service}（${mode === "bailian" ? "百炼" : "本地样例"}）`);
  if (!process.argv.includes("--no-open")) {
    const [command, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
      : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
    const browser = spawn(command, args, { stdio: "ignore" });
    browser.on("error", () => console.log("请在浏览器中打开 " + url));
  }
} catch (error) {
  console.error("演示启动失败：" + error.message);
  api.close();
  web?.close();
  process.exitCode = 1;
}

process.once("SIGINT", () => {
  web?.close();
  api.close();
});
