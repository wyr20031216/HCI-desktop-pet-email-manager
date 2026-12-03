---
name: mailpet-dev
description: MailPet 网页版团队开发角色路由。当用户说"我是人1/人2/人3/人4/人5"、"人X 开发某功能"、询问自己在 MailPet 项目里负责什么、或要开始开发 MailPet 的任何模块（service/存储/接入/卡片任务/规则）时使用。自动完成首次环境引导（git/node/克隆仓库），加载该角色的目录边界、契约与验收标准，并按"pull → 修改 → 自测 → 确认 → push"的循环开发。
---

# MailPet 角色开发路由

本技能面向**本机零环境**的队友：从装工具、拉项目到报出人员编号后直接开发，全流程覆盖。

## 第零步 · 首次引导（仅当本机没有可用仓库时执行）

触发条件：用户报了角色，但当前目录**没有 `app/` 目录，或没有 `.git` 目录**（后者是直接解压 zip 当工作区的常见情况——zip 副本没有 git 历史，不能 push）。处理：若当前目录有 `app/` 但无 `.git`，先问用户是否在副本里改过东西；没改过就丢弃副本按 0.3 重新 clone 到新目录；改过则先 `git init && git remote add origin https://github.com/wyr20031216/HCI-desktop-pet-email-manager.git && git fetch origin && git reset --hard origin/main` 会**覆盖本地改动**——所以必须先把用户改动的文件备份到别处再执行，完成后搬回。按序执行，每步把命令和结果讲给用户：

### 0.1 环境自检

```
git --version     # 缺失 → Windows: winget install Git.Git   mac: brew install git（装完重开终端再试）
node --version    # 需要 ≥ 18；缺失 → winget install OpenJS.NodeJS.LTS 或 nodejs.org 下载 LTS 安装包
```

npm 随 Node 自带。当前 `app/` 各包零依赖，装好 Node 即可运行，无需提前 npm install（自己后来加依赖时在**自己的包目录**里装）。

### 0.2 身份配置（仅首次，没有它无法提交）

```
git config --global user.name "<姓名拼音>"
git config --global user.email "<GitHub绑定邮箱>"
```

### 0.3 拉取项目

```
git clone https://github.com/wyr20031216/HCI-desktop-pet-email-manager.git
cd HCI-desktop-pet-email-manager
```

clone 失败（TLS/超时，国内网络常见）依次尝试：①原地重试 1–2 次 ②建议换网络（手机热点）③让浏览器打开 `https://github.com/wyr20031216/HCI-desktop-pet-email-manager/archive/refs/heads/main.zip` 下载解压作为临时工作副本（**此方式只能改代码，无法 push**；网络恢复后重新 clone 并把改动搬过去）。

### 0.4 推送权限（首次 push 时才需要）

Git 自带凭据管理器，首次 `git push` 会弹浏览器登录 GitHub，照做即可。若未弹出或失败：

```
winget install GitHub.cli      # 装好后重开终端
gh auth login                   # 选 HTTPS → Login with a web browser
```

### 0.5 首次冒烟（可选但建议）

```
cd app/service && npm run dev   # 另开浏览器访问 http://localhost:8787 看到 {"ok":true,...} 即环境就绪
```

引导完成后**回到第一步**解析角色。

## 现成基础设施（直接用，禁止重造）

- **mock 分析服务已部署并可运行**：`cd app/service && npm run dev` → `http://localhost:8787`。已实现 fixture 往返、selectionHash 服务端重算（发错回带 `devExpectedSelectionHash`）、五种故障注入（`X-Fault: invalid_json | bad_quote | rate_limited | provider_error | timeout`）、CORS。前端角色（人3/4/5）联调一律打这个地址，**不要自造假响应**
- mock 契约测试：`cd app/service && npm test`（改过 mock 相关代码必须重跑）
- 存储与数据层（队友已实现）：`app/addin/storage/`（storage-api + 测试）、`app/data/`（五类 demo fixtures、evaluate 脚本、虚拟邮箱 inbox.html）
- 契约真相源：`app/shared/types.ts`（D1 评审冻结后只读）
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
   push 被拒（他人先推了）→ `git pull --rebase` 后再 push；首次 push 弹浏览器登录属正常（见 0.4）；连续网络失败 → 告知用户"改动已在本地提交，网络恢复后 git push 即可"，重试不超过 3 次

收尾报告：本轮改了什么、验收结果、建议的下一轮任务。

## 常见请求对照

- "我是人X"（本机没项目）→ 先走第零步引导，再解析角色
- "我是人X" → 加载上下文待命，附当前阶段建议任务
- "我是人X，今天干什么" → 读 PHASE0.md 日程 + PLAN-9DAYS.md §7 给当日清单
- "我是人X，实现YY" → 走开发循环五步
- "我是队长/看全局" → 读 PLAN-9DAYS.md，报里程碑与风险状态
