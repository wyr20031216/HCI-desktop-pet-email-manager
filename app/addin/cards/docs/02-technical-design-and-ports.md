# 人4技术设计与接口

## 1. 目录边界

人4只修改 `app/addin/cards/`。业务代码通过类型导入使用 `app/shared/types.ts`，不直接访问 IndexedDB、Graph 或其他模块的内部状态。

## 2. 模块划分

| 文件 | 职责 |
| --- | --- |
| `contracts.ts` | 页面上下文、任务草稿、存储端口和页面句柄 |
| `evidence.ts` | UTF-16 证据复核、原文/编辑后选段定位 |
| `dates.ts` | 账号时区下的期限解释与格式化 |
| `task-service.ts` | 草稿、校验、幂等创建和状态转换 |
| `reminders.ts` | 到期查询、提醒持久化和去重 |
| `pages.ts` | 邮件结果、今日、任务三个页面 |
| `memory-storage.ts` | 开发与测试用内存存储替身 |
| `dev.ts` | 独立开发页和真实 mock 联调 |

## 3. 存储端口

人4只依赖以下结构化端口：

```ts
interface TaskStoragePort {
  saveTask(input: TaskInput): Promise<Task>;
  getTasks(): Promise<Task[]>;
  updateTask(taskId, changes, revision): Promise<Task>;
  getDueTasks(now): Promise<Task[]>;
  saveReminder(reminder): Promise<Reminder>;
  getReminders(): Promise<Reminder[]>;
}
```

人工补录需要将新候选写入现有分析存储时，可选使用 `saveAnalysis` 和 `getMailSnapshot`。没有这两个方法时，调用方必须通过 `ensureCandidate` 提供候选写入能力。

现有 `AccountStorage` 可直接结构兼容该端口，不需要运行时适配器或数据库耦合。

## 4. 页面接口

```ts
mountMailResult(container, context): PageHandle
mountToday(container, context): PageHandle
mountTasks(container, context): PageHandle
locateEvidence(field, paragraphs): EvidenceLocation
createTaskDraft(candidate, edits): TaskDraft
validateTask(draft, now): TaskValidation
confirmTask(draft, storage): Promise<Task>
changeTaskStatus(taskId, status, storage): Promise<Task>
refreshReminders(now, storage): Promise<ReminderRefresh>
```

页面返回 `{ ready, refresh, dispose }`。外壳切换页面时必须调用 `dispose()`，避免事件监听和定时器泄漏。

## 5. 稳定标识

分析候选 ID 与现有账号存储保持一致：

```ts
JSON.stringify([
  mailKey,
  result.bodyVersion,
  result.selectionHash,
  action.actionId,
])
```

人工候选使用 `manual:<mailKey>:<uuid>`。任务表单打开时固定候选 ID，重复保存沿用同一个键。

## 6. 安全与降级

- 所有邮件正文、标题、负责人和错误信息均通过 `textContent` 写入 DOM。
- 不记录完整正文、模型原始输出、Token 或账号凭据。
- 非法证据、非唯一引文和越界偏移都降级为待核对。
- 存储失败时不关闭表单、不清空输入，并显示可读错误摘要。
- 完成状态由业务状态阻止提醒，不依赖定时器是否存在。
