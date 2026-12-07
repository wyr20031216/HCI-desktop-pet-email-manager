# 虚拟邮箱与开发样本

`demo-inbox.json` 给出 `demo-alice`、`demo-bob` 两个固定账号，每封邮件有稳定的 `mailId`，并通过 `fixtureId` 指向 `fixtures/<fixtureId>/原文.txt` 和 `gold.json`。发件人均使用 `example.test`。正文一行一段，从 P1 编号。加样本后，重启现有的 Mock 分析服务即可按正文匹配。

五封开发样本覆盖课程通知、考试确认、群发任务、转发旧期限和多事项。评估集应存放在 Mock 服务读取范围之外。

## 打开虚拟邮箱

统一演示从仓库根目录运行 `node start-demo.mjs`。独立调试邮箱可运行 `node app/data/dev.mjs`，打开 `http://127.0.0.1:4173/`。两处均可切换 Alice 和 Bob、搜索邮件、读信并管理未读、星标和归档。状态按账号保存在各自地址下的浏览器存储。

独立邮箱的分析功能使用 8787 上的分析服务，可在另一个终端运行 `node app/service/mock.mjs`。两个入口都复用相同的分析客户端。样例的 `选段.txt` 记录已标注的默认选段，Mock 可用同一份标准答案处理已核对的转发邮件选段。

## 验证与评估

- `npm test` 检查证据位置和重复事项计数。无需安装依赖。启动现有 Mock 服务后，可设置 `MAILPET_MOCK_URL=http://localhost:8787` 再运行，额外验证五封邮件的 HTTP 往返。
- `npm run evaluate -- <模型输出目录> [标准答案目录]` 读取逐封输出，文件名为 `<fixtureId>.json`。默认使用当前的开发样本目录 `fixtures/`（包含 `fixture-0`）。正式评估时同时传入评估集目录。
- 脚本用归一化后的动作、办理人和期限原文做一对一匹配，并按实际正文校验证据的 UTF-16 偏移和唯一性。待复核列提供未匹配事项 ID，供人工判断语义等价或错误。Mock 返回的标准答案可用于自测。
