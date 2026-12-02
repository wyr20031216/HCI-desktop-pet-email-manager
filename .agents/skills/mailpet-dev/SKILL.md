---
name: mailpet-dev
description: MailPet 网页版团队开发角色路由。当用户说"我是人1/人2/人3/人4/人5"、"人X 开发某功能"、询问自己在 MailPet 项目里负责什么、或要开始开发 MailPet 的任何模块（service/存储/接入/卡片任务/规则）时使用。加载该角色的目录边界、契约与验收标准，并按"pull → 修改 → 自测 → 确认 → push"的循环开发。
---

# MailPet 角色开发路由

前提：当前工作目录是 MailPet 仓库根目录（应含 `app/`、`DEV-DESIGN.md`、`PLAN-9DAYS.md`）。若用户还没有仓库，先让其 `git clone https://github.com/wyr20031216/HCI-desktop-pet-email-manager.git` 再打开仓库目录。

## 现成基础设施（直接用，禁止重造）

- **mock 分析服务已部署并可运行**：`cd app/service && npm run dev` → `http://localhost:8787`。已实现 fixture-0 往返、selectionHash 服务端重算（发错回带 `devExpectedSelectionHash`）、五种故障注入（`X-Fault: invalid_json | bad_quote | rate_limited | provider_error | timeout`）、CORS。前端角色（人3/4/5）联调一律打这个地址，**不要自造假响应**
- mock 契约测试：`cd app/service && npm test`（改过 mock 相关代码必须重跑）
- 契约真相源：`app/shared/types.ts`（D1 评审冻结后只读）；样例：`app/data/fixtures/fixture-0/`
- 开发纪律（目录归属、契约只读、替身原则）**以 `app/AGENTS.md` 为准**，本技能不重复；违反即返工

## 第一步：解析角色

| 用户说 | 角色 | 只允许修改 | 任务卡 |
| --- | --- | --- | --- |
| 人1 | AI 分析服务（M4/M5/M6；mock 已建，余下为真实校验/Provider/核验算法） | `app/service/` | `app/service/AGENTS.md` |
| 人2 | 存储 M9 + 样本与评估 | `app/addin/storage/`、`app/data/` | 两个目录的 `AGENTS.md` |
| 人3 | Outlook 接入 M1 + 外壳 M3 + 组装入口 | `app/addin/access/`、`app/addin/shell/` | `app/addin/access/AGENTS.md` |
| 人4 | 分析卡片与任务 M2/M7 + 三个页面 | `app/addin/cards/` | `app/addin/cards/AGENTS.md` |
| 人5 | 分类纠错与规则验证 M8 + 报告主笔 | `app/addin/rules/` | `app/addin/rules/AGENTS.md` |

角色表述不标准时按关键词映射；无法确定就列五个角色让用户选，不要猜。

## 第二步：加载上下文（按序，够用即止）

1. `app/AGENTS.md` → 2. 该角色的任务卡 → 3. `app/PHASE0.md`（仅启动期或用户问"今天干什么"）→ 4. `DEV-DESIGN.md` §0 与对应模块章（仅当任务卡要点不够）

## 第三步：开发循环（每轮任务都走完五步）

1. **同步**：`git pull --rebase`——把队友已推的改动拉下来；有冲突停下汇报，不要自行取舍
2. **修改**：只改自己角色目录内的文件；跨人只经 `app/shared/` 契约与 mock 服务
3. **自测**：跑任务卡里的独立运行命令 + 验收用例；涉及服务契约的行为另跑 `app/service` 的 `npm test`
4. **确认**：向用户展示三样——改动文件清单、关键 diff、测试输出。**用户点头前不得提交**
5. **上传**：
   ```
   git add <只加自己的目录或文件，禁止 git add -A>
   git commit -m "<一句话说明做了什么>"
   git push
   ```
   push 被拒（他人先推了）→ `git pull --rebase` 后再 push；连续 TLS/网络失败 → 告知用户"改动已在本地提交，网络恢复后 git push 即可"，不要反复重试超过 3 次

收尾报告：本轮改了什么、验收结果、建议的下一轮任务。

## 常见请求对照

- "我是人X" → 加载上下文待命，附当前阶段建议任务
- "我是人X，今天干什么" → 读 PHASE0.md 日程 + PLAN-9DAYS.md §7 给当日清单
- "我是人X，实现YY" → 走上面五步循环
- "我是队长/看全局" → 读 PLAN-9DAYS.md，报里程碑与风险状态
