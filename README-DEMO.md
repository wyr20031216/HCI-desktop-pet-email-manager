# MailPet 演示指南

使用 Node.js 24。在仓库根目录双击 **演示启动.bat**，或运行 `node start-demo.mjs`。脚本会打开统一的 MailPet 页面，默认地址为 `http://127.0.0.1:4174/`。按 Ctrl+C 关闭本次启动的邮箱和分析服务。

## 演示流程

1. 选择 Alice，打开「初稿提交提醒」。确认发送预览只含 P1，再点「确认并分析」。
2. 点击「查看动作证据」查看原句。选择「由我负责」，填写任务及提醒后保存。
3. 打开「任务」检查待办，刷新后再次打开查看保存结果。到提醒时间后打开「今日」查看提醒。切换到 Bob 确认任务彼此隔离。
4. 在 Bob 的邮箱中分析「转发旧通知供存档」。预览默认排除历史原文，Mock 会返回「仅供知悉」。在「纠错与规则」修正本封，重分析后查看人工分类是否保留。
5. 展开「批量分析」，勾选样本后分别确认发送预览，再启动分析。收件箱支持搜索、未读、星标和归档。

## 分析模式

- 默认使用本地标注样例。运行 `node start-demo.mjs --mock` 可显式使用此模式。
- 如需接入百炼，在仓库根目录的 `.env` 中配置 `DASHSCOPE_API_KEY`。正常启动时，统一页面的单封分析和批量分析会使用同一个百炼服务，预览会显示接收方。
- 独立调试页面仍可启动。仓库根目录运行 `node app/data/dev.mjs` 启动人2邮箱，运行 `node app/addin/cards/dev-server.mjs` 启动人4卡片演示。人2邮箱的分析使用默认 8787 端口的分析服务。人4卡片演示自带 Mock 和内存存储。

## 联调测试

安装 IndexedDB 测试依赖，启动 Mock 演示后，在另一个 PowerShell 窗口运行以下命令。可用 `node start-demo.mjs --mock --no-open` 启动服务。

```powershell
npm --prefix app/addin/storage install
$env:MAILPET_MOCK_URL = "http://127.0.0.1:8787"
node --experimental-transform-types --import ./app/addin/storage/node_modules/fake-indexeddb/auto/index.mjs --test app/addin/access/access.test.mjs app/addin/access/batch.test.mjs app/addin/shell/integration.test.mjs app/addin/shell/account.test.mjs app/addin/cards/tests/*.test.ts app/addin/storage/storage.test.mjs app/data/data.test.mjs app/service/test.mjs
```
