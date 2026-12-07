#!/usr/bin/env node
/**
 * MailPet 一键演示启动：拉起全部三个服务并打开浏览器
 *   1) 虚拟邮箱      http://127.0.0.1:4173/   （人2）
 *   2) 前端界面      http://127.0.0.1:4175/   （人4，内嵌完整分析链路）
 *   3) 分析服务演示  http://localhost:8787/  （人1；有密钥=真AI，无密钥=假数据）
 * 用法：node start-demo.mjs  （或双击 演示启动.bat）
 * 真AI：在仓库根目录建 .env 文件写一行 DASHSCOPE_API_KEY=sk-xxx（.env 不入库）
 * 停止：关闭本窗口，或在窗口里按 Ctrl+C
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const HAS_KEY = Boolean(process.env.DASHSCOPE_API_KEY);

// 可选 .env：DASHSCOPE_API_KEY=sk-xxx（演示机写一次即可，勿提交）
const envFile = path.join(root, '.env');
if (!HAS_KEY && fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const realAI = Boolean(process.env.DASHSCOPE_API_KEY);

const SERVICES = [
  { name: '虚拟邮箱（人2）', script: 'app/data/dev.mjs', url: 'http://127.0.0.1:4173/', env: {} },
  { name: '前端界面（人4，含完整分析链路）', script: 'app/addin/cards/dev-server.mjs', url: 'http://127.0.0.1:4175/', env: {} },
  {
    name: `分析服务演示（人1，${realAI ? '真AI' : '假数据（无密钥）'}）`,
    script: 'app/service/mock.mjs',
    url: 'http://localhost:8787/demo',
    env: { PORT: '8787', MOCK: realAI ? '0' : '1', ...(realAI ? { DASHSCOPE_API_KEY: process.env.DASHSCOPE_API_KEY } : {}) },
  },
];

console.log('MailPet 演示启动中…\n');
const children = [];
for (const s of SERVICES) {
  const child = spawn(process.execPath, [path.join(root, s.script)], {
    cwd: root,
    env: { ...process.env, ...s.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => process.stdout.write(`[${s.name}] ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`[${s.name}] ${d}`));
  children.push({ child, s });
}

async function waitUp(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(1500) });
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  return false;
}

// 已在跑的服务（端口被占）也视为可用：先探测再开浏览器
for (const { s } of children) {
  const up = await waitUp(s.url);
  console.log(`${up ? '✅' : '❌'} ${s.name}  ${s.url}${up ? '' : '（未就绪，稍后手动刷新）'}`);
}

console.log('\n正在打开浏览器… 关闭本窗口即停止全部服务。');
if (process.platform === 'win32') {
  for (const { s } of children) spawn('cmd', ['/c', 'start', '', s.url], { detached: true, stdio: 'ignore' });
} else if (process.platform === 'darwin') {
  for (const { s } of children) spawn('open', [s.url], { detached: true, stdio: 'ignore' });
} else {
  for (const { s } of children) spawn('xdg-open', [s.url], { detached: true, stdio: 'ignore' });
}

process.on('SIGINT', () => {
  for (const { child } of children) child.kill();
  process.exit(0);
});
