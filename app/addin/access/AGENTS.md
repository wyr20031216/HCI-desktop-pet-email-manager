# AGENTS.md · 人3｜Outlook 接入与应用外壳（M1 + M3 外壳 + 组装入口）

先读 `../AGENTS.md` 与 `../../DEV-DESIGN.md` 的 §0、M1、M3 章。允许修改 `app/addin/access/` 与 `app/addin/shell/`；你是**唯一组装入口**（shell 里可以 import 各业务模块的挂载函数，其他人没有此例外）。M3 的业务页面不归你——归人4/人5。

## 对外接口（唯一耦合面）

- 产出 `AnalysisRequest`（v1 契约）发给分析服务；提供 `getCurrentMail()` / `onMailChanged(handler)` / `prepareSelection(mail, edits)` / `analyzeSelection(selection)` / `getAccountContext()`（见 `app/shared/access-api.ts`）
- 外壳：`mountApp(ports)` / `navigate(view)`（见 `app/shared/ui-api.ts`），**D1 同时交付 `createStubPage()` 替身页**供外壳开发期使用

## 实现规格（要点）

1. **生命周期与代次**：Office.onReady 后绑定当前项；打开/切换邮件/切换账号时递增界面代次，清旧卡片、取消可取消请求；固定窗格监听 ItemChanged；异步回调先核对代次再更新
2. **迟到守卫**（伪代码照 DEV-DESIGN M1）：账号/代次/邮件引用/正文版本/选段摘要任一变化→丢弃；requestId 不匹配→丢弃；版本或摘要不同→标过期
3. **选段管线**：body.getAsync 纯文本 → 换行统一 LF → 段落依序编号 P1、P2…+ 偏移表 → 全文 UTF-8 SHA-256 作 bodyVersion；排除附件/收件人/可识别签名/历史引用，用户可删段
4. **selectionHash**：有序「段号,文本」无额外空白 UTF-8 JSON 数组序列化后 SHA-256；编辑段另记与原段对应
5. **发送预览**：显示供应商、勾选段落与实际发送文本，点"用 AI 分析"才发送
6. **授权**：MSAL.js/NAA 取 Analyze.Mail 令牌（首版最简校验）；Graph 权限按需单独申请

## 独立验收（自测标准）

假 Outlook 测试页 + **真实 mock**（`cd app/service && npm run dev` → `http://localhost:8787`，CORS 已开）：fixture-0 文本生成的 selectionHash 与服务端重算一致（序列化规则见 `shared/types.ts` 尾注——hash 算错会收到 400，错误体的 `devExpectedSelectionHash` 可用来核对，但接入层必须自己算对）；A 请求未返回时切到 B，A 的迟到结果不出现；发送文本与预览逐字一致。注意 **mock 只认 fixtures 目录里已标注样本的文本**（目前 fixture-0），测其他邮件需请人2 在 `app/data/fixtures/` 加目录后重启 mock。

## 运行

`npm run dev:fake`（假 Outlook + 外壳 + 替身页）。manifest 与真宿主旁载 D5 后才接。
