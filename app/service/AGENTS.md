# AGENTS.md · 人1｜AI 分析服务（M4 受理 + M5 模型调用 + M6 引文核验）

先读 `../AGENTS.md` 与 `../../DEV-DESIGN.md` 的 §0 和 M4/M5/M6 章。只允许修改 `app/service/`。

> **当前状态（mock 已实现，契约测试全绿）**：`mock.mjs` 已实现 fixture 匹配往返、selectionHash 重算校验、五种故障注入与 CORS，`npm test` 9 用例通过。**你的剩余任务**：① M4 真令牌五项校验（当前是可降级的格式校验）② M5 BailianProvider（`MOCK=0` 路径，接口已留在 mock 结构里）③ M6 `verifyResult` 引文定位纯函数——注意当前 mock 直接回 gold 的 located 偏移、**不做真实核验**，把 M6 算法接进服务端路径并用边界样例补测。

## 对外接口（唯一耦合面）

- `POST /api/v1/mail-analysis`：请求/响应/错误契约见 DEV-DESIGN §0.1–0.2，类型在 `app/shared/types.ts`
- 内部：`invokeModel(request)`（M5）、`verifyResult(raw, paragraphs)`（M6），仅服务端内部使用

## 实现规格（要点）

1. **M4 受理**：Bearer 令牌五项校验（签名/签发者/受众/有效期/租户 + `Analyze.Mail` 范围）——首版可降级为格式校验，逻辑写全、配置降级；按账号查配额；正文只在请求内存处理；重算 selectionHash 与请求值比对
2. **M5 模型调用**：百炼 `/chat/completions`，`response_format.type=json_object`，固定版本提示模板，禁用工具调用；单封一次调用、20 秒超时；密钥仅从环境变量/密钥管理读取；日志只记请求号、版本、耗时、用量、错误类别
3. **M6 引文核验**（伪代码照 DEV-DESIGN M6）：值为空→`missing`；无有效段号或引文→`unverified`；在对应段落按字面查找，从首个命中后一位继续找，无命中或再次命中→`unverified`；唯一命中→`located` + 半开区间 [start,end)，**偏移按 UTF-16 代码单元**
4. 结构检查：数组上限 20 事项、单条引文 ≤500 码点，超限/结构错误整份拒绝（502 `provider_error`）；为通过核验的事项分配 actionId
5. 错误码 7 个：`invalid_request`/`payload_too_large`/`unauthorized`/`forbidden`/`rate_limited`(带 Retry-After)/`provider_error`/`timeout`，错误体 `{requestId, code, retryable}`；**任何错误不产生任务**
6. 限额：≤30 段、≤12000 码点、≤20 候选事项；mock 模式读 `app/data/fixtures/`，带故障注入开关（无效 JSON / 错误引文 / 超时 / 429 / 504）

## 独立验收（自测标准）

- curl 跑通附录样例（fixture-0）：请求往返、响应回送 requestId/bodyVersion/selectionHash/modelVersion/templateVersion
- UTF-16 偏移正确（"提交初稿" [3,7)、"组长" [1,3)、dueRaw 为 missing）
- 四种故障注入各自返回正确 HTTP 码与 code；错误路径不产生任何任务

## 运行

`npm run dev`（服务 + mock 模式）；`npm test`（契约测试 + M6 单测）。开发期用 fixtures 与模型 mock，不需要前端。
