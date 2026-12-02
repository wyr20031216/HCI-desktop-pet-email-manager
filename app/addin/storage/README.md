# 人2 · 本地存储

在 Node.js 22.18 或更新版本下运行 `npm install` 和 `npm test`。测试使用 `fake-indexeddb` 和两个固定的虚拟账号。

```ts
import { createStorage } from "./index.ts";

const storage = createStorage();
const alice = storage.bindAccount("demo-alice");
const bob = storage.bindAccount("demo-bob");
const aliceMails = await alice.getMailSnapshot();
```

`bindAccount(accountId)` 返回绑定到该账号分区的接口。调用方切换账号时改用新的接口对象。虚拟邮件以 `virtual:<mailId>` 作为 mailKey，候选 ID 由调用方按分析结果和 actionId 稳定映射。账号和邮件样例见 `../../data/demo-inbox.json`。

`storage-api.ts` 是团队评审前的人2接口草案。分析摘要和邮箱正文由调用方管理，存储层写入邮件索引、分类、候选及证据。任务保存按 candidateId 去重，更新使用任务修订号。规则模块提交已算好的变更和快照版本，`commitRuleChanges` 在一个事务内核对版本、保存变更并记录历史。
