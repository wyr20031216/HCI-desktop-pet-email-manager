# AGENTS.md · MailPet 网页版（全员通用规则）

AI 编码助手进入任何一个子目录开发前，先读本文件。项目 = Outlook 网页加载项 + 同域分析服务（百炼千问）+ IndexedDB 本地存储。

## 目录归属（只允许修改自己负责的目录）

| 目录 | 负责人 |
| --- | --- |
| `app/service/` | 人1 |
| `app/data/`、`app/addin/storage/` | 人2 |
| `app/addin/access/`、`app/addin/shell/` | 人3（唯一组装入口） |
| `app/addin/cards/` | 人4 |
| `app/addin/rules/` | 人5 |
| `app/shared/` | 全员共有，D1 冻结后只读；修改需全员同意 |

## 必读契约

- **mock 分析服务已部署**：`cd app/service && npm run dev` → `http://localhost:8787`（用法、故障注入、调试技巧见 `app/service/README.md`）。前端开发一律打此地址，禁止自造假响应；mock 只返回 `app/data/fixtures/` 已标注样本
- 开发规格唯一依据：仓库根 `DEV-DESIGN.md`。先读其 §0（契约表 / 错误码 / 枚举 / 限额），再读自己模块的章节
- 契约代码：`app/shared/`（types.ts / storage-api.ts / access-api.ts / ui-api.ts / task-api.ts / rule-api.ts），import 使用，禁止复制重定义
- 枚举一律英文码：`action_required` / `info_only` / `needs_review`；`located` / `unverified` / `missing`。界面文案走前端字典
- `bodyVersion` 客户端计算，服务端不校验仅回传；`selectionHash` 服务端重算核对

## 开发纪律

1. **替身优先**：开发期不等待他人模块——mock 服务 / fixture JSON / fake-indexeddb / 假 Outlook / createStubPage()，各包 README 写明自己的替身用法
2. **fixture-0**：`app/data/fixtures/fixture-0/`（详细设计附录样例）D1 即可用，不等 30 封样本库
3. **独立可运行**：每个包至少一条独立运行命令（npm script），写进本目录 README；验收以命令 + 用例为准
4. 不 import 他人目录的实现代码；跨人只经过 shared/ 契约、HTTP、fixtures 文件
5. 联调只发生在 D5（组装+存储）、D6（端到端+真模型）、D7–D8（验收）三个窗口
