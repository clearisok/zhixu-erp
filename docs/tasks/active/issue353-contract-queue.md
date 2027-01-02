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

## 发布与回退

仅配套发布 Next 网站和个人服务。无数据库迁移，无需更换独立引擎或内网传输端。先核对当前版本、备份、无在途任务及回退制品。上线后核对镜像、挂载、健康、页面和权限。失败时恢复旧的两项版本，保持原业务目录、队列和回执。重启后本人需重新连接或核对，旧复核不能触发写入。交付、正式发布和用户验收分别以 Issue 记录为准。
