# Git 与集成交付规范

## 1. Git 流程

- 分支：`feature/person4-cards-task-reminders`
- 基线：远程 `main`
- 只暂存 `app/addin/cards/` 下文件
- 禁止 `git add -A`、强制推送和直接改 `main`
- 推送前若远程已更新，先 `git pull --rebase origin main` 并重跑测试
- 测试失败不推送

## 2. 人3接入步骤

1. 导入 `mountMailResult`、`mountToday`、`mountTasks` 和 `styles.css`。
2. 将当前账号的 `AccountStorage` 作为 `storage` 传入页面上下文。
3. 分析完成后把 `AnalysisResponse`、当前邮件信息、段落及编辑映射传给 `mountMailResult`。
4. 在“今日”和“任务”入口分别调用 `mountToday`、`mountTasks`。
5. 页面切换前调用当前句柄的 `dispose()`。
6. 通过 `onNavigate`、`onEvidence` 和 `onTaskConfirmed` 连接外壳导航与桌宠角标。

## 3. 上下文最小示例

```ts
mountMailResult(container, {
  result,
  mail: {
    mailKey: `virtual:${mail.mailId}`,
    subject: mail.subject,
    sender: mail.sender,
    sentAt: mail.sentAt ?? null,
    timeZone: mail.timeZone ?? "Asia/Shanghai",
    paragraphs: mail.paragraphs.map((paragraph) => ({
      id: paragraph.id,
      text: paragraph.text,
      sentText: preview.paragraphs.find((item) => item.id === paragraph.id)?.text,
    })),
  },
  storage: session.db,
  projectTags: [],
  onTaskConfirmed: (task) => refreshPetBadge(task),
  onTaskChanged: (task) => refreshPetBadge(task),
});
```

## 4. 已知契约缺口

远程 `app/shared/` 当前只有 `types.ts`，尚无 `ui-api.ts` 和 `task-api.ts`。人4先在自身目录提供结构兼容接口，避免修改冻结的共享目录。团队确认后可将 `contracts.ts` 类型迁移到共享契约。

## 5. 交付检查

- 修改清单只包含人4目录。
- 测试报告记录命令和结果。
- README 包含独立运行、测试和接入方法。
- PR 描述列出实现范围、未完成项和联调要求。
