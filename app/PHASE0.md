# PHASE0.md · 工程准备与骨架 Runbook（D1–D3，对应计划 §1–§2）

本文件是启动期任务单。**已由 AI 预置**的部分直接跳过评审以外的工作，未做的按负责人认领。

## 已预置（无需再做，D1 只需评审确认）

| 项 | 位置 | D1 动作 |
| --- | --- | --- |
| 目录骨架 + 各包 AGENTS.md | `app/` 全目录 | 全员认领，读自己的 AGENTS.md |
| v1 契约草案 | `app/shared/types.ts` | 人1 主评，全员过目后冻结（D1 晚入库） |
| fixture-0（附录样例） | `app/data/fixtures/fixture-0/` | 人2 核对与 v1 同构后冻结 |
| **mock 分析服务（已实现并通过契约测试）** | `app/service/`（`npm run dev` → :8787；`npm test`） | 人1 主评代码与契约一致性；确认后标记冻结 |

## D1 任务（除契约评审外）

| 任务 | 负责人 | 要点与验收 |
| --- | --- | --- |
| 百炼 Key + 地域/模型 ID 申请 | 人1 | 提交申请即可，Key 到位前一切走 mock |
| Entra 注册 + 宿主权限申请 | 人3 | 提交申请；批不下来走假 Outlook 备选 |
| 技术栈确认 | 全员 | TypeScript + Vite / Node 单端点 / manifest v1.1；不同意当天提出 |
| 其余 shared 契约草案 | 人2/人3/人4/人5 | storage-api / access-api / ui-api / task-api / rule-api 各自出签名草案，D1 晚随 types.ts 一并冻结 |
| 与老师确认 To Do 是否硬性要求 | 人2 或队长 | 确认前云同步一律按扩展 |

## D2 任务

| 任务 | 负责人 | 要点与验收 |
| --- | --- | --- |
| Mock 评审收尾（服务已可运行，见上表） | 人1 | 核对故障注入行为与 §0.2 契约一致；补充 team 需要的额外 fixture 场景 |
| CI + 本地 HTTPS | 人3 主责，人1 配合 | GitHub Actions（typecheck + vitest）跑通；本地 https 证书（office-addin-dev-certs 或 vite-plugin-mkcert），manifest 能引用 |
| 样本库冻结 | 人2 | 10 开发 + 20 评估封入库；评估集目录权限只读 |
| 加载项外壳 + 假 Outlook | 人3 | manifest + Office.onReady + ItemChanged + 代次；假 Outlook 页可切换邮件 |
| dev 挂载页 | 人4、人5 | cards/dev.html、rules/dev.html 各自可独立打开并渲染 fixture-0 |

## D3 任务：骨架完成

各包按自己 AGENTS.md 的"实现规格"开工；D3 检查点 = 每人 `npm run dev/test` 独立可跑。

## Mock 分析服务规格（已实现 · `app/service/mock.mjs`，评审与扩展基准）

- 端点即生产端点 `POST /api/v1/mail-analysis`，**mock 是模式不是另一套服务**：`MOCK=1` 时跳过令牌与模型调用，按 selectionHash/段落数从 `app/data/fixtures/` 匹配返回 gold.json
- 匹配规则：fixture-0 优先（段落 = "请组长提交初稿。" 即命中）；其余按 gold 的 paragraphs 前缀比对，命中失败返回 `invalid_request`（这也是一种测试）
- **故障注入**：请求头或查询参数 `X-Fault: invalid_json | bad_quote | timeout | rate_limited | timeout_504`——invalid_json 返回非法 JSON 体；bad_quote 返回引文在段落中重复出现的字段（check 必须 `unverified`）；timeout 挂 20s 后 504；rate_limited 返回 429 + Retry-After: 30
- 回送字段齐全：requestId/bodyVersion/selectionHash/modelVersion(`mock`)/templateVersion(`mock-v0`)
- 验收：契约测试对 fixture-0 往返断言全绿；五种注入各自返回 §0.2 约定的 code；任何错误路径不产生任务
