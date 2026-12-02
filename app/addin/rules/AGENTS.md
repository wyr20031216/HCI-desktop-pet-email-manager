# AGENTS.md · 人5｜分类纠错、规则验证及报告（M8 + 纠错/验证页面）

先读 `../AGENTS.md` 与 `../../DEV-DESIGN.md` 的 §0、M8 章。只允许修改 `app/addin/rules/`。规则/影响记录只经 `app/shared/storage-api.ts`（getRuleSnapshot / commitRuleChanges）持久化到人2 的 M9；不得直接修改任务。

## 对外接口（唯一耦合面）

- 输入：响应中的 classification（英文码枚举）+ 存储快照
- 输出：`classify(mail, rules, review)` / `correctMail` / `previewRule` / `applyRule` / `pauseRule` / `previewUndo` / `undoRule` / `evaluateChanges` / `mountRules` / `mountValidation`（见 `rule-api.ts` / `ui-api.ts`）

## 实现规格（要点）

1. **判定优先级**（伪代码照 DEV-DESIGN M8）：单封人工覆盖 > 项目规则（取该层启用序号最大）> 发件人规则（同左）> 解析分类；未分析邮件初始 `needs_review`
2. **单封纠正**：默认只改本封，人工覆盖立即生效并保留来源（写 Review）
3. **范围匹配**：发件人按规范化邮箱地址等值匹配；项目按 tagId 匹配（Tag 表在人2 的 M9，先建/选标签再推广）
4. **预览冻结**：冻结样本 ID、逐封修订号、规则集修订号、候选条件；对每封分别跑当前规则集与拟生效规则集；输出命中原因、前后分类、人工覆盖项、一封未命中对照（全命中则注明）；条件或样本变动作废旧预览
5. **提交**：同事务重读冻结版本，有变化拒绝并展示新预览；单调启用序号；后续匹配邮件持续记录影响
6. **暂停/撤销**：暂停只停未来匹配；撤销先展示影响清单，跳过人工改过/修订不同/他版本接管的记录，原来源已撤销则按剩余版本重算；分类变更不联动删改已有待办
7. **验证页**：有独立人工参照才记"改善/变差"（错→对/对→错），无参照只记"分类变化"；A/B/C 场景（讲座、考试同发件人 + 无关对照）
8. **报告**：D5 起写设计章，D9 合稿（各人写各自模块的实现说明，你只做合稿与总述）

## 独立验收（自测标准）

判定优先级纯函数单测通过（人工>项目>发件人>解析四层覆盖）；A/B/C fixture 预览输出正确差异与未命中对照；样本变动后旧预览被拒；撤销跳过人工覆盖记录；无人工参照时不输出"改善/变差"。

## 运行

`npm run dev`（rules/dev.html 独立挂载）+ `npm test`（vitest 纯函数单测）。判定输入用 fixture-0（classification=`action_required`）；构造 info_only / needs_review 场景优先用本地样本对象做纯函数测试，需要走 mock 时请人2 在 `app/data/fixtures/` 补对应样本目录。
