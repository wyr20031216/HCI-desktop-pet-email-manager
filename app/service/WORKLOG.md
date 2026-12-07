# 人1 · 开发工作日志（app/service）

| 时间 | 动作 | 结果 |
| --- | --- | --- |
| D0-1 | 角色确认：人1，M4/M5/M6；边界 app/service/；环境自检 git/node 通过 | ✅ |
| D0-2 | git pull 因网络受阻跳过；依据最近远程快照确认 app/service 无队友改动，无冲突风险 | ⚠️ 记录在案 |
| W1 | 创建本工作日志 | ✅ |
| W2 | 任务拆解：①M6 verifyResult 纯函数+单测 ②M5 Provider 接口（Mock 出原始 JSON / Bailian 骨架）③M4 auth 校验模块 ④服务主路径重构为 provider→verify 管线 ⑤全量测试 | ✅ |
| W3 | 新增 `verify.mjs`（M6）：结构检查（枚举/≤20 事项/引文≤500 码点，超限整份拒 502）+ 引文定位算法（首命中后继续找，唯一命中→located+[start,end) UTF-16 半开区间；无/多命中→unverified；空值→missing） | ✅ |
| W4 | 新增 `providers.mjs`（M5）：Provider 接口；MockProvider 改为输出"模型原始 JSON"（剥离 gold 的 start/end/check 与 actionId，位置必须由 M6 重算）；BailianProvider 完整实现（/chat/completions、json_object、20s 超时、429/504 错误映射、密钥仅走环境变量）；MOCK=0 切换 | ✅ |
| W5 | 新增 `auth.mjs`（M4）：Bearer 结构校验 + AUTH_STRICT=1 严格模式（exp/iss 租户白名单/aud=api://mailpet/scp 含 Analyze.Mail）；签名校验需 JWKS 留待 Entra 联调（设计允许降级） | ✅ |
| W6 | 重构 `mock.mjs` 主路径为完整管线：auth → 请求校验 → selectionHash 重算 → Provider → M6 核验 → 响应；bad_quote 注入改为"引文替换为不存在句"→ 由 M6 自然判 unverified（更真实）；健康检查显示 provider 名与 modelVersion | ✅ |
| W7 | 测试升级 `test.mjs`：原 9 例全保留（补 auth 头），新增 M6 边界 5 例（唯一/多次/无命中/空值/整份拒绝）+ M4 降级与严格模式 2 例，共 17 例 | ✅ 全绿 |
| W8 | 同步队友数据：从远程快照补齐本地 `app/data/`（lzh 的 5 组 demo fixtures + 虚拟邮箱 + 评估脚本，19 个文件，仅新增未改动） | ✅ |
| W9 | 跨样本冒烟：demo-group 走完整管线 200，三字段 located，M6 偏移 [13,19) 回切原文验证通过——证明对人2 的 gold 格式零改动兼容 | ✅ |
| W10 | 新增 `GET /demo?fixture=X&fault=Y` 浏览器演示路由（免 auth/免 hash，方便非技术同学看效果） | ✅ |
| W11 | 真实模式适配：供应商返回 JSON 字符串统一在管线内 parse（非法 JSON→502）；fixture 加载抽为公共 `loadFixtures()`，/demo 在真实模式可用 | ✅ 17 例回归全绿 |
| W12 | **真实百炼联调通过**：`MOCK=0 DASHSCOPE_API_KEY=***`（sk- 密钥，仅环境变量，不落盘）。首次 key（OS- 前缀）401，换 sk- 密钥后成功 | ✅ |
| W13 | 真实模式验证：qwen-plus 下 fixture-0/demo-group/demo-exam 全部 200 且引文 located；`?fault=bad_quote` 正确降级 unverified；**自拟新邮件**（非 fixture）POST 完整链路通过：action/dueRaw located 且 P1 正确、owner missing 符合原文 | ✅ |
| W14 | 代码经 cherry-pick 整理分叉后推送远程（fd998e1）；`/demo` 升级可视化页面（浏览器访问渲染邮件原文+高亮+任务卡片，程序访问仍返回 JSON），17 例回归全绿 | ✅ |
| — | **待确认后提交**（未 commit、未 push） | ⏳ |

## 本轮改动文件清单

新增：`verify.mjs`、`providers.mjs`、`auth.mjs`、`WORKLOG.md`
修改：`mock.mjs`（管线重构）、`test.mjs`（9→17 例）
同步（非本人目录，仅补齐队友已推送内容）：`app/data/` 19 个文件

## 下轮建议

1. 真实百炼联调（等 DASHSCOPE_API_KEY）：`MOCK=0 npm run dev` 即切真模型，记录耗时/用量
2. Entra JWKS 签名校验接入（等租户审批）
3. prompt 模板迭代（D7，只用开发集）

