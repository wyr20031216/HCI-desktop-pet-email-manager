# 人4 · 分析卡片、任务与提醒

实现 M2、M7 及“邮件结果 / 今日 / 任务”页面。模块只通过结构化的 `TaskStoragePort` 调用现有账号存储，不直接访问 IndexedDB 或 Graph。

## 独立开发

Node.js 22.18 或更新版本：

```powershell
cd app/addin/cards
npm install
npm run dev
```

开发服务器会自动启动仓库现有 mock 分析服务，并打印页面地址。页面可切换 `fixture-0` 和多事项样例，也可请求 mock 的 `bad_quote` 降级状态。

## 测试

```powershell
npm test
npm run typecheck
```

测试覆盖证据定位、重复引文、编辑后选段、期限解释、越期提醒、幂等建单、状态恢复和提醒去重。

## 对外接口

```ts
import {
  mountMailResult,
  mountToday,
  mountTasks,
} from "./index.ts";
```

三个页面均接收可选的 `storage`、`now()`、`onNavigate()`、`onTaskConfirmed()` 和 `onTaskChanged()`，并返回 `{ ready, refresh, dispose }`。完整上下文示例见 `docs/05-git-and-integration-handoff.md`。

演示步骤和截图见 `docs/06-demo-script.md`。

## 边界

- 不直接操作 IndexedDB 或 Graph。
- 不保存完整邮件正文、Token 或模型原始输出。
- 邮件内容始终以纯文本渲染。
- 人工补录通过现有 `saveAnalysis()` 写入候选，不修改他人的存储实现。
