# #289 v2.3 · 建单前检查分项原因

[方案和用户决定](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8210172279) · [v2.2](issue289-precheck.md) · [已发布的上一版](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8210087442)

Codex 转录用户决定，2026-12-30 北京时间，开票需求对话。

> 继续细分原因，CI 通过后合并、再部署并只读复查

| 位置 | 原提示 | 本版本 |
| --- | --- | --- |
| 核平预览、本人历史的建单前检查 | 明细有变化 | 按字段列出缺失、空白、格式异常或不符的行数 |

[个人服务](../../../tools/ainuoke-bridge/ainuoke_bridge/plan_draft.py)仅在原校验未通过时补充解释，不以解释结果放行。每行的每类原因只计一次，原因可重叠。已明确关联付款申请、未返回、字段未通过和可用行分别统计。不能将字段未通过推断为已占用。未调整草稿、可用条件、分摊、确认、历史记录或内网协议。

[接口](../../../server/toolbox-plan-draft.ts)仅接受固定分类和范围内计数，不传报表原值。本人页面保留时间和独立确认，结果不进入供应商打印或复制稿。[离线测试](../../../tools/ainuoke-bridge/tests/test_plan_draft.py)覆盖空值、缺列、格式、发票、费用、状态及金额。[集成测试](../../../server/integration/toolbox-plan-records.integration.test.mjs)覆盖同一行多项原因、手机、打印、重查清除及检查无写入。

沿用已核实的 feat/module-289，干净快进至 main e099e4bff46b813c3df82f43defacee7aa72a615。覆盖 Python 3.12 的 289 项、内网 26 项及隔离数据库与浏览器 11 项。发布前须完整 CI、备份、隔离恢复及回退验证。仅切换个人服务及网页，维持原单人内网范围。连接失效由本人重新连接，不生成付款单、不送审、不付款。

## #314 主线整合

[用户决定](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8211795527)，2026-12-30。保留原功能提交 00b69f31cedad38d42930c9ff7ab74673eaf7541 及其基线。已使用独立发布的 #312 和 #308 所在主线 9b28a0b0177ce714e10e5622ebf6ca9f796ebe62 作为整合基线。共享文档保留两侧内容，发布清单沿用主线全部证据。此次整合未修改开票、品牌或报价代码。合并和部署须核实整合提交的完整 CI。
