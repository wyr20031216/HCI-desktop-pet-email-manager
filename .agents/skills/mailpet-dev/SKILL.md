---
name: mailpet-dev
description: MailPet 网页版团队开发角色路由。当用户说"我是人1/人2/人3/人4/人5"、"人X 开发某功能"、询问自己在 MailPet 项目里负责什么、或要开始开发 MailPet 的任何模块（service/存储/接入/卡片任务/规则）时使用。加载该角色的目录边界、契约、规格与验收标准，直接进入开发状态。
---

# MailPet 角色开发路由

前提：当前工作目录是 MailPet 仓库根目录（应含 `app/`、`DEV-DESIGN.md`、`PLAN-9DAYS-final-简体.md`）。若不在仓库根目录，先请用户用 AI 编码工具打开仓库再继续。

## 第一步：解析角色

| 用户说 | 角色 | 只允许修改 | 必读任务卡 |
| --- | --- | --- | --- |
| 人1 | AI 分析服务（M4 受理 / M5 模型调用 / M6 引文核验 / mock） | `app/service/` | `app/service/AGENTS.md` |
| 人2 | 存储 M9 + 样本与评估 | `app/addin/storage/`、`app/data/` | 两个目录各自的 `AGENTS.md` |
| 人3 | Outlook 接入 M1 + 外壳 M3 + 组装入口 | `app/addin/access/`、`app/addin/shell/` | `app/addin/access/AGENTS.md` |
| 人4 | 分析卡片与任务 M2/M7 + 今日/任务/邮件结果页 | `app/addin/cards/` | `app/addin/cards/AGENTS.md` |
| 人5 | 分类纠错与规则验证 M8 + 报告主笔 | `app/addin/rules/` | `app/addin/rules/AGENTS.md` |

角色表述不标准时（如"我是做存储的"、"我负责服务端"）按关键词映射；无法确定就列出五个角色让用户选，不要猜。

## 第二步：加载上下文（按序读取，不要跳读全文）

1. `app/AGENTS.md` —— 通用规则（目录归属、契约纪律、替身原则、fixture-0）
2. 该角色的任务卡（上表）—— 边界 / 唯一耦合面 / 实现规格 / 独立验收 / 运行命令
3. `app/PHASE0.md` —— 仅当用户问"今天干什么"或处于 D1–D3 启动期
4. `DEV-DESIGN.md` 的 §0 与该角色模块章节 —— 仅当任务卡要点不够、需要算法细节或字段级契约时

## 第三步：开工

1. 先用三行向用户确认：**角色 / 可改目录 / 本次任务**（用户没指定任务时，按 PHASE0.md 日程给出当前阶段建议）
2. 开发全程遵守（出处 app/AGENTS.md，违反即返工）：
   - 不修改 `app/shared/`（契约 D1 冻结后只读；要改先让用户去和全队确认）
   - 不 import 他人目录的实现；跨人只走 shared 契约、HTTP、fixtures
   - 开发期一律用替身：mock 服务 / fixture JSON / fake-indexeddb / 假 Outlook / createStubPage()，绝不"等人"
   - 每完成一项功能，运行该包任务卡里的独立运行命令和验收用例，贴出结果
3. 收尾报告三件事：改了哪些文件、验收命令与输出、下一步建议

## 常见请求对照

- "我是人X" → 加载上下文，待命，附当日建议任务
- "我是人X，今天干什么" → 读 PHASE0.md 日程 + 计划 §7，给当日清单
- "我是人X，实现YY" → 直接开发，按任务卡规格实现并用验收标准自测
- "我是队长/我要看全局" → 读 PLAN-9DAYS-final-简体.md，给里程碑与风险状态
