# AGENTS.md · 人2｜数据存储 M9（+ 样本与评估，另见 app/data/AGENTS.md）

先读 `../AGENTS.md` 与 `../../DEV-DESIGN.md` 的 §0 和 M9 章。只允许修改 `app/addin/storage/`（及 `app/data/`）。**你是 M9 唯一实现者，其他人不建数据库。**

## 对外接口（唯一耦合面）

`app/shared/storage-api.ts` 的函数签名（bindAccount / clearAccount / saveAnalysis / getMailSnapshot / saveTask / getTasks / updateTask / getDueTasks / saveReminder / getReminders / getRuleSnapshot / commitRuleChanges 及 Tag 管理），供人3/人4/人5 调用。M9 只做持久化与版本检查，不决定业务规则。

## 实现规格（要点）

1. **九个对象仓库**：MailRef（mailKey，来源+宿主 ID 唯一，修订号递增）、Candidate（candidateId）、Task（taskId，candidateId 唯一）、Reminder（taskId+提醒版本，唯一键去重）、**Tag（tagId，客户端 crypto.randomUUID，名称唯一）**、Review（mailKey，人工覆盖+人工参照）、Rule/Change（D8 规则范围启用）、SyncOp（随 To Do 扩展）
2. **版本迁移**：`DB_VERSION` 常量 + `onupgradeneeded` 按版本递增建仓/加索引；已发布版本迁移逻辑不可改
3. **事务一致性**：任务与可选同步意图同一读写事务；规则变更集与影响记录同一事务；以事务完成事件为成功信号；网络访问一律在事务外；回滚保留草稿；多窗格并发用唯一索引 + 修订号检测
4. **账号分区**：按租户+用户+邮箱分区，表内键隐含分区；`bindAccount()` 开发期接受任意账号字符串（fake-indexeddb）
5. 完整正文、供应商原始输出、令牌一律不入库；切换账号先作废在途请求再清内存切分区

## 独立验收（自测标准）

fake-indexeddb 单测覆盖：账号隔离（A 区数据 B 区不可见）；重复保存同一 candidateId 只产生一条任务；事务中断回滚且草稿保留；过期修订号（expectedVersions 不符）提交被拒；Reminder 唯一键去重。

## fixtures 与 mock 的关系

`app/data/fixtures/` 是 **mock 服务的直接数据源**：mock 启动时自动加载每个子目录的 `原文.txt` + `gold.json`，按请求段落全文匹配返回。**新增 fixture 目录 = 扩展 mock 的返回范围**（无需改服务代码），加完重启 `npm run dev` 生效。gold 必须与 v1 响应同构、偏移逐字可定位（照 fixture-0 的写法）。

## 运行

`npm test`（vitest + fake-indexeddb）。开发期不需要真实账号与 Graph 授权（D5 联调才接）。
