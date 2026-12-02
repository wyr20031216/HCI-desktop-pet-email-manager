# AGENTS.md · 人4｜分析卡片、任务与提醒（M2 + M7 + 今日/任务/邮件结果页面）

先读 `../AGENTS.md` 与 `../../DEV-DESIGN.md` 的 §0、M2、M7 章。只允许修改 `app/addin/cards/`。存储只经 `app/shared/storage-api.ts` 调用人2 的实现，**不直接碰 IndexedDB 或 Graph**。

## 对外接口（唯一耦合面）

- 输入：v1 核验响应（`app/shared/types.ts`）+ 人3 的邮件上下文（`access-api.ts`）
- 输出：`mountMailResult(container, context)` / `locateEvidence(field, original)` / `createTaskDraft` / `validateTask` / `confirmTask` / `changeTaskStatus` / `refreshReminders(now)` / `mountToday` / `mountTasks`（见 `ui-api.ts` / `task-api.ts`）

## 实现规格（要点）

1. **证据卡**：每个 actionId 一张卡，动作/办理人/期限三字段各带 check 状态（located 有 [start,end) 高亮、unverified 只显文字、missing 显示缺失）；字段可单独回看证据段落；引文用 M6 的 UTF-16 偏移映射回原文；选段被编辑时若只能在发送文本定位，显示"来自编辑后的选段"并提供重读入口
2. **归属询问**：分类为 action_required 但办理人不明确时询问"这项任务由你负责吗？"——确认负责/改字段/标记与我无关/只看证据返回
3. **期限解释**：sentAt + 账号时区解释相对日期并展示推定值供确认；歧义保留原话；缺期限显示"未注明"；人工补录字段标"用户填写"，**不得显示为 AI 证据**
4. **建单去重**：表单打开即固定 candidateId；重复保存/刷新恢复沿用此键，已存在则返回已有任务
5. **时间校验**（照 DEV-DESIGN M7 表）：none/date/datetime 三档精度，不补造截止时刻；提醒晚于截止→警示并建议截止前 30 分钟（仅日期建议前一日同时刻）；保留越期提醒须二次确认；已过提醒强制修改
6. **状态机与提醒**：待办⇄等待中；任一未完成可转完成；撤销完成恢复完成前状态并重算提醒；(taskId, 提醒版本) 去重；面板重开可见错过提醒

## 独立验收（自测标准）

fixture-0 渲染三字段卡片 + 引文回跳正确；17:00 截止选 18:00 提醒出现警示、改 16:30 可保存；同一 candidateId 双击保存只产生一条任务；完成后提醒停用、撤销后恢复。

## 运行

`npm run dev`（cards/dev.html 独立挂载）+ **真实 mock**（`cd app/service && npm run dev` → `:8787`；或直接 import `../data/fixtures/fixture-0/gold.json` 做静态渲染）。fixture-0 自带三种 check 状态可渲染：action/owner 为 `located`（含 [3,7)/[1,3) 偏移）、dueRaw 为 `missing`；**测 `unverified` 降级态**给请求加头 `X-Fault: bad_quote`（引文清空、check 降级）。需要更多分类场景（info_only/needs_review）请人2 补 fixture。不等外壳。
