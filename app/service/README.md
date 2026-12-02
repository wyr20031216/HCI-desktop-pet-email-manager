# @mailpet/service · 分析服务（M4/M5/M6）

当前状态：**mock 模式可用**（PHASE0 D2 交付）；M4 受理 / M5 百炼调用 / M6 引文核验按 `AGENTS.md` 规格开发中。

## 运行

```bash
npm run dev        # 启动 mock 服务，默认 http://localhost:8787（PORT 可改）
npm test           # 契约测试：fixture-0 往返 + UTF-16 偏移 + 五种故障注入
```

零依赖，Node ≥ 18。默认 mock 模式；`MOCK=0` 预留给真实 provider。

## 用法

健康检查：`GET /` → `{ok, mode, fixtures}`。
分析请求：`POST /api/v1/mail-analysis`，字段见 `../shared/types.ts`。

`selectionHash` 必须与服务端重算一致（序列化规则见 types.ts 尾注）。发错了会得到 400，且错误体带 `devExpectedSelectionHash`——直接复制重发即可，无需自己算。

## 故障注入（请求头 X-Fault 或 ?fail=）

| 值 | 行为 |
| --- | --- |
| `invalid_json` | 200 但响应体非法 JSON |
| `bad_quote` | 引文降级 `unverified` 且无位置 |
| `rate_limited` | 429 + Retry-After: 30 |
| `provider_error` | 502 provider_error |
| `timeout` | 挂 20 秒后 504 timeout（测试时耐心点） |

任何注入路径都不产生任务。

## CORS

已开放（`*`），前端（人3/人4）开发期可直接跨端口调用。
