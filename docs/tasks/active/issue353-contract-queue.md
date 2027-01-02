# #353 · 合同金额与统一确认 v1

2027-01-02 · [改进建议](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8299149006) · [用户决定](https://github.com/clearisok/zhixu-erp/issues/353#issuecomment-8299718091) · [Issue #353](https://github.com/clearisok/zhixu-erp/issues/353)

用户在本次合同上传对话中明确批准两项调整、测试和 CI 全通过后合并到 main 及正式部署，真实上传和验收由本人完成。V2 范围限现有工具箱的合同复核和本批确认。分支 `fix/353-contract-review-queue` 从干净的 `c92caff17308eacd328d8a5668bdfb2b5a6ab998` 开始。

| 位置 | 调整前 | 调整后 |
| --- | --- | --- |
| 报告、详情 | 单一金额且未识别与不一致共用提示 | 扫描件、艾诺科、差额分列。缺失不补零，仅在可比时做十进制减法 |
| 复核 | 单份确认后发送 | 差异合同加入本批待上传，可撤销。已通过的合同保留在待上传 |
| 批次 | 只汇总直接通过的单据 | 清单标明人工复核来源，最后由本人统一确认 |

## 隔离验证

[浏览器回归](../../../server/integration/toolbox-writes-ui.integration.test.mjs)使用临时 PostgreSQL、每人独立的临时工具目录、Chrome 临时配置和模拟上游。合成三份面辅料合同覆盖未识别、相差一分和一致。复核、撤销、刷新和取消均无写入。统一确认后按三份回执分别核对文件和确认次数。覆盖原供方漏字、报表标记与空附件、发票及对账。首次用相同锚点导航模拟刷新未发生文档重载，改为浏览器实际刷新后验证通过。

[电脑列表](evidence/issue353-contract-queue/contract-amounts.png) · [手机列表](evidence/issue353-contract-queue/contract-amounts-390.png) · [单份复核](evidence/issue353-contract-queue/contract-difference.png) · [批次清单](evidence/issue353-contract-queue/contract-queue.png) · [手机确认](evidence/issue353-contract-queue/contract-queue-390.png)

[权限回归](../../../server/integration/toolbox-edge-permissions.integration.test.mjs)覆盖跨批、无权限、过期连接、重复、撤销、重放与旧直传。[断网测试](../../../server/integration/edge-upload-check.py)覆盖金额、权限版本、原件、页码、时效和快照变化。保留原上传防重、回执和结果不明时只回查的限制。

## 本地检查

实现提交 `ebaab42b7723ff9fdd05002ce561a0b12f07c841`。类型、规范、默认与 Next 构建、服务端编译通过。默认环境全量测试 1,169 项、Next 浏览器与服务回归 29 项、个人工具桥 321 项、独立引擎离线上传 40 项通过，分组之间可能存在重叠。首次误用 Next 构建变量跑默认套件，恢复默认配置后报价测试和全套均通过。

新增 D353 后，历史文档的 Git 对象去重总量为 67,351,977 字节，超过单批 64 MiB。[回归测试](../../../tests/release-baseline-guard.test.mjs)按清单顺序每批最多读取 64 项，逐项验证历史 Git 原件及 SHA-256。保留读取器、原有上限、负例和全部历史记录。

以本次核实的主线执行发布基线检查通过，涉及两个 UI 文件。独立发布回归 192 项通过。

## 发布与回退

仅配套发布 Next 网站和个人服务。无数据库迁移，无需更换独立引擎或内网传输端。先核对当前版本、备份、无在途任务及回退制品。上线后核对镜像、挂载、健康、页面和权限。失败时恢复旧的两项版本，保持原业务目录、队列和回执。重启后本人需重新连接或核对，旧复核不能触发写入。交付、正式发布和用户验收分别以 Issue 记录为准。

## 同步个人会话恢复

主线 [#349](https://github.com/clearisok/zhixu-erp/pull/349) 已合入 `1728959f396ab442df32af9f2e438147b75785d0`，本分支从 `8739a6738ab9c742cda5c597a5cf99e8b3ea69f9` 合并该主线。保留 D348 的按需重连、恢复条件及测试。沿用主线每组 64 项的证据读取和逐条摘要验证，保留双方的全部历史。复核仍绑定连接代次，恢复会话不恢复上传确认。#348 的接收端及内网个人端发布单独核验，#353 只更新配套的站点和个人服务。

## 同步 #356

主线 `c8a6168f460c973108d1c5bacf983ab70b4f3233`，本分支 `fc73f1c2d0c5ae087fe2d888a50119d3382f5933`。保留 [#356 逐单物料核对](https://github.com/clearisok/zhixu-erp/pull/356) 的完整报表拆合判定和缺失隔离，沿用已验证的旧行和时间，发布与真实核对见 [#354](https://github.com/clearisok/zhixu-erp/issues/354)。本次合同流程不改同步和采集。 保留双方决定、原始冻结证据及同步前的状态记录。

## 同步 #352

主线 `cf92acd162f50259092ac0ae0d02a579f26c8fda`，本分支 `816842ed490b47702c281db1bfe86ab2c58598d0`。保留 [#352 物料详情视图](https://github.com/clearisok/zhixu-erp/pull/352) 的自建视图优先与全部列置尾。#352 本次暂不发布。正式站只从核实的已发布版本加上 #353 的合同增量构建，核验源码与已合并差异一致，单独记录运行版本。 保留双方决定、原始冻结证据及同步前的状态记录。
