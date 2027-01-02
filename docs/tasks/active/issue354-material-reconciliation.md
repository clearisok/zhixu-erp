# #354 · Next 逐单物料的申购变更

2027-01-02 · [问题及 v1 方案](https://github.com/clearisok/zhixu-erp/issues/354) · [批准与范围](https://github.com/clearisok/zhixu-erp/issues/354#issuecomment-8299816167) · [判断规则](../../features/AINUOKE_SYNC_RELIABILITY.md#逐单申购拆分合并和待核) · [决策](../../DECISION_LOG.md#d354--逐单申购变更按物料核验)

从干净 main `c92caff17308eacd328d8a5668bdfb2b5a6ab998` 开始，分支 `feat/module-354`。逐单报表原来只要缺少一个历史需求编号，就拒绝同合同的全部更新。经核对，重新分色的申购可能有新编号，单凭缺号无法区分业务调整与不完整读取。

## 交付范围

- 保持原目录、身份、范围、完整性、采购和出运核验。只对 Next 的完整逐单读取做变更核对。未通过报表级校验仍保留整单上次结果。独立历史回放沿用原有严格规则。
- [采集端](../../../server/ainuoke-source/material-trial.ts)先生成当期完整行及单位证据。[计算](../../../server/ainuoke-source/material-reconciliation.ts)仅保留需要待核的旧行和时间，记录拆合前后的明细编号。每轮由当期原始视图和待核记录构造下轮可信集合，避免重复累积。保留原有版本，不改写源单。
- [接收端](../../../server/edge/accept.ts)依据自己的历史版本复算，拒绝丢失或篡改待核行、时间及替换关系，逐笔验证归属和索引。先更新接收端及读取端，再恢复新采集端。发布前保留三端版本、原始数据和配置，兼容旧索引。新格式已有待核行时，接收与读取需保持配套版本，不能让旧解析器误用候选。
- [页面数据](../../../server/cargo/next-materials.ts)按实际行号配对核对时间和单位。待核明细仅保留原有效数，不参与自动催料。后续有效行恢复后自动解除待核。未新增查询、配置、权限、数据库迁移或界面路径。出运、国内领料、成本和独立报表沿用原有处理。

## 验证与验收

[专项](../../../server/integration/material-reconciliation.test.ts)覆盖同编码不同名称、分色、反向合并、小数、缺失及恢复、数量和单位冲突、多对多、落盘重启与接收篡改。[模拟同步](../../../server/integration/next-window.test.ts)覆盖旧的缺失提示、同单继续更新、离线接收核验与拒绝丢失待核行。

Next 验收检查指定合同的旧提示、来源时间、拆合前后数量及采购入库关联，核实其余物料、出运和读取消费回执。只公开脱敏结果。工程验证、部署和用户验收单独记录在 [#354](https://github.com/clearisok/zhixu-erp/issues/354)。
