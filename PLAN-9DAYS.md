# MailPet 网页版｜9 天开发计划与分工

5 人 × 9 天。D9 交付可演示系统、评估数据、报告及录屏。依据原 PLAN-9DAYS.md、概要设计（第 3–6 页）及详细设计（M1–M9、§2–9、附录）。本文只定义分工、接口、交付与验收，不重复设计说明书的算法。

## 1. Phase 0 · 工程准备（全员，D1–D2）

| 任务 | 负责人 | 交付内容 |
|---|---|---|
| 仓库工程化 | 人3 主责，全员确认 | 建立 app/、addin/、service/、shared/、data/、docs/design/；原型不动 |
| 技术栈定型 | 全员 | TypeScript + Vite、Node 单端点、Office manifest 版本 |
| 合成邮件样本库 | 人2 主责，全员供稿 | 五类邮件及 gold JSON；10 封开发、20 封评估 |
| CI 与本地开发 | 人3 主责，人1 配合 | GitHub Actions typecheck + 单测、本地 HTTPS |
| 契约定义 | 全员 | D1 冻结 v1、存储 API、fixtures 格式及必要的内部接口（附录样例作为 fixture-0 同日入库），见下文接口冻结章节 |
| 外部权限申请 | 人1、人3 | 百炼 Key、Entra 注册及宿主权限申请 |

## 2. Phase 1 · 骨架与 Mock（D1–D3，与 Phase 0 重叠）

| 任务 | 负责人 | 交付与验收 |
|---|---|---|
| Mock 分析服务 | 人1 | 按 v1 返回 fixture JSON；可注入无效 JSON、错误引文、超时、429、504；D2 可用 |
| 契约测试 | 人1 | 附录请求与响应往返、UTF-16 偏移测试 |
| IndexedDB 存储骨架 | 人2 | 对象仓库（含新增 Tag 标签表）、账号分区、事务、修订号；D2 提供内存替身，D3 完成骨架，fake-indexeddb 单测 |
| 加载项外壳 | 人3 | manifest、任务窗格、Office.onReady、ItemChanged、界面代次；含 ui-api 替身页 createStubPage()；D2 假 Outlook 可运行 |
| 卡片与任务替身 | 人4 | 基于 fixture-0 渲染、内存存储替身，不等待真服务或数据库；自带 cards/dev.html 独立挂载 |
| 规则与验证替身 | 人5 | 基于 fixture-0 的纯函数测试及存储替身，不等待真数据库；自带 rules/dev.html 独立挂载 |

D2 晚完成 mock HTTP 往返及契约测试；D3 完成骨架。两个 Phase 并行，不额外增加九天工期。

## 3. 全员必须遵守的解耦纪律

1. 每人只修改自己的目录；业务模组不得 import 他人的具体实现，只依赖 shared/ 的公共类型与接口。唯一例外是人3 负责的组装入口，用于注入各模组实现。
2. 跨人协作只通过已冻结的 HTTP 契约、存储与内部函数签名、页面组装接口及数据文件格式。不得直接读写他人的内部状态或数据库。
3. D1 冻结接口。修改内部实现不必通知其他人；修改接口、数据格式、错误语义或副作用必须取得全员同意。
4. 开发期使用替身：人1 使用 fixtures 和模型 mock；人2 使用 fake-indexeddb 与固定输出；人3 使用假 Outlook 和 mock HTTP；人4 使用 fixture JSON 和内存存储；人5 使用纯函数与 fixture。任何人不得因其他模组尚未完成而停止独立开发与测试。
5. 冷启动不等人：详细设计附录样例即 **fixture-0**，D1 随契约一并入库。人1 的 mock、契约测试，人4 的卡片渲染，人5 的规则单测直接基于 fixture-0 开发；人2 的 30 封样本库是扩展集（D2 冻结），不阻塞任何人。
6. 外壳不等页面：`ui-api.ts` 冻结时同步提供 `createStubPage()` 替身页实现。人3 用替身页开发外壳、导航与组装入口直至 D6；人4、人5 的页面组件各自提供独立 dev 挂载页（`cards/dev.html`、`rules/dev.html`）自测，不依赖外壳存在，D6 才接入真实页面。
7. 存储不等人3：开发期 `bindAccount()` 接受任意账号字符串并以 fake-indexeddb / 内存分区运行；真实账号上下文与 Graph 授权仅在运行时联调需要（D5）。
8. **独立可运行是解耦的验收标准**：每个工作包自带一条独立运行命令（npm script 或 curl 脚本，写入各包 README）——任何人 clone 仓库后可单独跑通任何一个人的包。不满足此条的包不算完成骨架。

## 4. 用户功能与负责人

| 用户可以做什么 | 模组 | 负责人 |
|---|---|---|
| 在 Outlook 开启邮件、选段、预览发送内容 | M1 | 人3 |
| 扫描近期收件箱、勾选并分批分析 | M1 | 人3（扩展） |
| 点击 AI 分析，取得摘要、分类、动作、负责人及期限 | M4–M6 | 人1 |
| 点击证据回看原句、确认是否由自己负责、修正字段 | M2 | 人4 |
| 六个入口的外壳、导航与无障碍框架（M3 仅指外壳） | M3 外壳 | 人3 |
| 今日、任务、邮件结果三个页面（属人4 自己的工作包目录，非 M3 共管） | M2/M7 页面 | 人4 |
| 纠错与规则、验证两个页面（属人5 自己的工作包目录，非 M3 共管） | M8 页面 | 人5 |
| 建立待办、设定提醒、完成或恢复任务 | M7 | 人4 |
| 修正单封分类、预览规则影响、启用、暂停、撤销 | M8 | 人5 |
| 重新开启后保留任务与规则、切换账号、清除本地数据 | M9 | 人2 |
| 将任务同步到 Microsoft To Do 并核对结果 | M9 | 人2（扩展） |
| 确保分析准确性、取得测试及评估结果 | 评估（非独立产品模组） | 人2 主责，全员提供样本 |

**范围：** D6 必须完成单封分析、证据核对、本地待办与提醒、单封纠错和规则预览；D8 完成规则提交、暂停、撤销及验证。批量扫描、To Do 同步为原设计功能，但原计划未排定完整工期，列为扩展，核心稳定且权限具备才接入；未完成须在报告明示，不算完整设计验收通过。

## 5. 五人工作包与接口

以下除原设计已定义的 HTTP/Office/Graph 接口外，函数名称均为建议的内部契约，D1 确认后冻结。内部函数不是新增 HTTP 路由；每个接口只有一个实现负责人。

### 人1｜AI 分析服务（M4、M5、M6）

| 提供的接口 | 调用方 | 用户功能 |
|---|---|---|
| `POST /api/v1/mail-analysis` | 人3 | 点击分析后取得核验过的摘要、分类及候选事项 |
| `invokeModel(request)`（内部 M5） | M4 | 一次模型调用提取多个事项 |
| `verifyResult(raw, paragraphs)`（内部 M6） | M4 | 取得可信的原句位置；缺失或重复引文不误高亮 |

依赖：人2 开发 fixtures；百炼 `/chat/completions`。负责令牌校验、配额、固定模板、模型版本、20 秒超时及错误映射。提供 mock 与故障注入；不读写邮箱、不建立任务。独立验收：curl 可跑通附录样例；UTF-16 偏移正确；无效 JSON、错误引文、429、超时均按契约处理。D9 交付模型版本、耗时、用量及服务部署说明。

### 人2｜数据存储、样本与测试（M9）

| 提供的接口 | 调用方 | 用户功能 |
|---|---|---|
| `bindAccount(account)` / `clearAccount(account)` | 人3 | 账号隔离、清除本机数据 |
| `saveAnalysis(mail, candidates)` / `getMailSnapshot(query)` | 人3、人4、人5 | 保留必要的分析证据、查阅已分析邮件及规则样本 |
| `saveTask(candidate, task, syncIntent?)` / `getTasks(query)` / `updateTask(task, revision)` | 人4 | 保存、查阅及更新待办；重复保存不重复建单 |
| `getDueTasks(now)` / `saveReminder(record)` / `getReminders(query)` | 人4 | 重开面板可见错过的提醒，提醒不重复 |
| `getRuleSnapshot(query)` / `commitRuleChanges(changeSet, expectedVersions)` | 人5 | 保存人工纠错、规则与影响记录；拒绝过期预览 |
| `listTodoLists()` / `syncTask(taskId)` / `reconcileSync(opId)` / `resolveSyncConflict(decision)` | 人4（扩展） | 选择 To Do 列表、同步、核对及处理双端冲突 |
| `fixtures/`、`evaluate` 统计脚本 | 人1、人3、人4、人5 | 间接保障分析品质；输出精确率、召回率、唯一定位率 |

负责九个 IndexedDB 对象仓库（原八张 MailRef、Candidate、Task、Reminder、SyncOp、Rule、Change、Review，外加评审新增的 Tag 标签表；SyncOp 建表随 To Do 扩展）、唯一键、修订号、原子事务及回滚。规则提交接口同时支持人工覆盖、启用、暂停、撤销的变更集；M9 只执行持久化与版本检查，不决定分类或提醒业务规则。同步若实现，使用 Graph GET lists、POST tasks、GET/PATCH task；固定 opId 对账，不盲目重发。依赖人3 提供已核对账号及按需 Graph 授权。独立验收：fake-indexeddb 测试账号隔离、重复建单、事务回滚、过期版本；评估脚本可读取标准答案及模型输出。人2 是 M9 唯一实现者，人4 不再另建数据库。

### 人3｜Outlook 接入与应用外壳（M1、M3 外壳；M3 业务页面不在此包）

| 提供的接口 | 调用方 | 用户功能 |
|---|---|---|
| `getCurrentMail()` / `onMailChanged(handler)` | 人4、应用外壳 | 开启及切换邮件，清除过期结果 |
| `prepareSelection(mail, edits)` / `analyzeSelection(selection)` | 应用外壳 | 预览选段、确认后发送 AI 分析 |
| `getAccountContext()` / `getGraphToken(scope)` | 人2、应用外壳 | 登入、按需授权、账号隔离 |
| `scanInbox()` / `analyzeBatch(selections)` / `cancelBatch()` / `retryFailed(ids)` | 应用外壳（扩展） | 最近 7 天最多 50 封抽样，每批最多 5 封、并发 2 封，取消或重试 |
| `mountApp(ports)` / `navigate(view)` | 应用组装入口 | 六个入口切换、设定及整体页面组装 |

依赖：人1 HTTP 契约、人2 存储接口、人4/5 页面接口。负责 manifest、Office.onReady、ItemChanged、body.getAsync、MSAL/NAA、双 SHA-256、界面代次及迟到响应守卫。批量读取使用 Graph inbox messages，需 Mail.Read。独立验收：假 Outlook + mock HTTP 可完成选段分析；切换邮件不串扰；发送文本与预览一致。D9 交付 README、旁载及部署步骤（人2 协助）。

### 人4｜分析卡片、任务与提醒（M2、M7 及其页面）

| 提供的接口 | 调用方 | 用户功能 |
|---|---|---|
| `mountMailResult(container, context)` / `locateEvidence(field, original)` | 人3 | 展示摘要、分类、事项及原句定位 |
| `createTaskDraft(candidate, edits)` / `validateTask(draft, now)` | 任务页 | 确认责任人、修正期限、检查提醒时间 |
| `confirmTask(draft)` / `changeTaskStatus(taskId, status)` | 任务页 | 加入待办、等待、完成、撤销完成 |
| `refreshReminders(now)` / `mountToday(container)` / `mountTasks(container)` | 人3 | 今日提醒、错过提醒及任务列表 |

依赖：人1 核验响应、人3 邮件上下文、人2 存储接口。负责相对日期解释、编辑后证据映射、人工补录、任务时间校验及提醒判定；只通过人2 的接口读写，不直接操作 IndexedDB 或 Graph。独立验收：fixture 渲染、证据回跳、17:00 截止/18:00 提醒警示、重复保存只一条任务、完成后停止提醒。D9 交付截图、录屏与演示视频。

### 人5｜分类纠错、规则验证及报告（M8 及其页面）

| 提供的接口 | 调用方 | 用户功能 |
|---|---|---|
| `classify(mail, rules, review)` | M8；人3 分析完成后 | 按人工覆盖 > 项目 > 发件人 > AI 结果显示分类 |
| `correctMail(mailKey, classification)` | 纠错页 | 只修改本封邮件 |
| `previewRule(condition, sample)` / `applyRule(preview)` | 纠错页 | 查看影响清单及未命中对照，确认后推广 |
| `pauseRule(ruleVersion)` / `previewUndo(ruleVersion)` / `undoRule(preview)` | 纠错页 | 暂停后续匹配，安全撤销历史影响 |
| `evaluateChanges(changes, references)` / `mountRules(container)` / `mountValidation(container)` | 人3 | 查看分类变化及有人工参照时的改善、变差、持平 |

依赖：人1 分类字段、人2 规则快照与原子提交接口。M8 决定分类及变更集，M9 保存；不得直接修改任务。新分析邮件也经 M8 判定并记录规则影响。独立验收：A/B/C 样本预览、人工优先、过期预览拒绝、撤销跳过人工修改；无参照不宣称改善。D5 开始报告，D9 合稿。

## 6. D1 接口冻结与目录规划

| 契约文件 | 主责 | 冻结内容 |
|---|---|---|
| `shared/types.ts` + schema | 人1 | v1 请求、响应、错误、证据字段 |
| `shared/storage-api.ts` | 人2 | 存储接口、数据实体（原八张 + 新增 Tag 标签表；SyncOp 随 To Do 扩展）、账号分区、修订及事务语义 |
| `shared/access-api.ts` | 人3 | 邮件上下文、授权、选段及事件 |
| `shared/ui-api.ts` | 人3，与人4/5 确认 | 页面 mount、导航、分析结果传递、业务服务注入 |
| `shared/task-api.ts` / `shared/rule-api.ts` | 人4 / 人5 | 任务及规则服务的输入、输出、失败语义 |
| `data/fixtures/` 格式 | 人2 | 原文、段落、发件时间、时区、gold JSON；开发与评估分离 |

HTTP 契约沿用详细设计 §3：请求 `requestId, bodyVersion, selectionHash, paragraphs, locale, timeZone, sentAt`；响应回送关联字段及 `modelVersion, templateVersion, summary, classification, actions`。Field 含 value/evidence/check；Action 含 actionId/action/owner/dueRaw；证据偏移为 UTF-16 半开区间。错误 400/413、401/403、429、502、504；429 遵循 Retry-After。选段摘要按附录有序 JSON 阵列序列化后计算 SHA-256。完整字段约束以原详细设计为准。

契约补遗（评审裁定，D1 一并冻结）：分类与核验枚举采用英文码——`action_required` / `info_only` / `needs_review` 与 `located` / `unverified` / `missing`，界面文案由前端字典负责；`bodyVersion` 由客户端计算，服务端不校验、仅原样回传；错误体 code 完整枚举为 `invalid_request` / `payload_too_large` / `unauthorized` / `forbidden` / `rate_limited` / `provider_error` / `timeout`（对照表见开发参考文档 DEV-DESIGN §0）。

接口冻结与替身开发遵循第 3 节全员解耦纪律。**真正的代码拼装只发生在三个联调窗口**：D5（人3 页面组装 + 存储联调）、D6（端到端 + 真模型）、D7–D8（验收走查）；窗口之外任何人不修改他人目录，也不得因"等联调"暂停自己的独立开发。

```text
app/
  service/          人1
  data/             人2：fixtures、评估脚本
  addin/access/     人3：M1
  addin/shell/      人3：M3 外壳、组装入口
  addin/storage/    人2：M9
  addin/cards/      人4：M2、M7 及其页面
  addin/rules/      人5：M8 及其页面
  shared/           共同契约
  docs/design/      原设计文件与图
```

技术栈沿用原计划：TypeScript + Vite、Node 单端点、IndexedDB、HTTPS、GitHub Actions typecheck + 单测。原型保留不动。

## 7. 九天日程

| 日期 | 人1：服务 | 人2：存储/评估 | 人3：接入 | 人4：卡片/任务 | 人5：规则/报告 |
|---|---|---|---|---|---|
| D1 | Key 申请、v1 契约 | 存储契约、标注规范 | Entra 申请、工程/外壳契约 | 任务及页面契约 | 规则契约、标注规范 |
| D2 | mock、契约测试 | 冻结 10 开发+20 评估样本、存储骨架 | manifest、假 Outlook、HTTPS | fixture 卡片骨架 | 规则纯函数骨架 |
| D3 | M5 模型调用 | 八仓库、分区及事务 | 选段、正文版本 | 证据定位、时间校验 | 优先级、单封纠错 |
| D4 | M4/M5/M6 串联 | 存储单测、评估脚本 | 双摘要、迟到守卫 | 任务表单、提醒 | 规则预览、提交 |
| D5 | 真 Key 联调 | 存储联调、验收脚本 | HTTP、页面组装 | 任务状态及去重 | 暂停/撤销、报告设计章 |
| D6 | 端到端、真模型 | 测试及修复 | T1–T3 组装走查 | 今日/任务走查 | 纠错预览走查、报告实现章 |
| D7 | 冻结候选模板、评估 | 盲测及统计；有余力才做 To Do | 权限验证；有余力才做批量 | 修复、录屏准备 | 规则验证、报告 |
| D8 | 指标定稿 | 验收、统计表 | 部署文件、演示 | 截图录屏 | 规则完整验收、合稿 |
| D9 | 模型记录 | 评估数据、README 协助 | 部署及演示 | 视频 | 报告定稿 |

D1–D2 全员合计提供 30 封合成邮件（平均每人 6 封），涵盖课程通知、考试确认、群发任务、转发旧期限、多事项。人2 统一标注与分割；评估集不供 prompt 调整。D7–D8 如需修改模板，仅使用开发集；最终模板冻结后由人2 执行 20 封盲测并报告分子、分母。若已看过评估结果再调整，须标明非独立盲测。

## 8. 交付与验收

| 时间 | 通过条件 | 主责 |
|---|---|---|
| D1 晚 | 契约、目录、CI 入库 | 全员，人3 组装 |
| D2 晚 | mock 往返成功、样本分割冻结 | 人1、2、3 |
| D6 晚 | 选段 → 分析 → 证据 → 本地建单 → 纠错预览；一次真模型调用（若 Key 未到则标记待验） | 全员 |
| D8 晚 | 规则提交/暂停/撤销、核心验收及评估表定稿 | 人2、5，全员修复 |
| D9 | 系统、报告、录屏、部署说明、评估数据 | 全员 |

核心验收：切换邮件无串扰；多事项及缺期限正确显示，错误引文不高亮；超时/限流不建任务；提醒越期警示、重复保存不重复建单、完成恢复；规则预览与提交一致、撤销不覆盖人工判断；账号隔离、存储失败保留草稿、键盘与 200% 放大可操作。扩展验收另列：批量 2/1/2 计数及失败重试；To Do 创建回读、丢失响应对账、双端冲突、真设备通知。未实测不得标记通过。

风险：百炼 Key 延迟可用 mock 或获准的兼容供应商，报告如实说明；学校租户未批准则用假 Outlook 外壳演示，不宣称已完成真宿主认证；Graph 权限缺失保留本地模式。面板关闭不保证本地即时提醒，重开才补登；云通知须实测。NAA 联调大概率无法在演示前走通，报告如实写明"已实现校验逻辑，联调受租户审批限制"；To Do 云同步是否为课程硬性验收要求，D1 与老师确认，确认前一律按扩展对待。

**本次计划调整（待团队 D1 确认）：** M9 统一交人2，取消人4 重复存储实现；M3 外壳交人3、各业务页交人4/5；批量与云同步列扩展而非无条件承诺；补足内部接口与组装入口；修正原计划“盲测后调 prompt”的评估泄漏风险。未改动原设计外部 HTTP 契约，内部函数尚未实现或联调。
