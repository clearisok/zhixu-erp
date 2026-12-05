# 艾诺科同步可靠性修复 — Issue193

2026-12-06，用户本聊天第0–7节明确授权开发、隔离测试及会话隔离后的实时只读验证。Refs [#193](https://github.com/clearisok/zhixu-erp/issues/193)。不访问Production、不修改Junto、不部署、不恢复Worker、不启用清理、不删除历史或自动修正真实业务库。

## Baseline

- 成功fetch并核实main：`ab855176ee8721ed7e3e049a69850866b9be9269`；起点detached / clean。
- 独立开发分支：`fix/ainuoke-sync-reliability`；不包含其他任务dirty。
- 当前Junto Staging应用只读inspect：声明`190e452deae52f264474308458f83a41d5fe2d6e`，image `sha256:763369c4e8e82de81c84d6a2b599f8e852af2cbcecd575d973667a38d61e60c6`、healthy。此为当前应用事实，非每次历史Worker的镜像证明。
- 12/5历史调查的两次selected_source_invalid具体原始异常仍未知，不继续无效追溯，不把4400差额或分页问题补造成历史根因。

## 统一实施与验收阶段

1. 统一分页协议：500目标、50历史显式版本；请求/校验/checkpoint/预算/Bridge/预检/初始化一致；边界自动化。每个阶段独立测试、接力和commit。
2. 采集完整性、故障隔离、受控诊断：保留业务行重数；排序无关比较；无完整性依据不发布、不覆盖可信head；共享身份/目录与单合同影响分层；有界重试/隔离/幂等重放；持久回调上下文隔离回归。
3. 独立只读审计：固定合同/报告、50与500对照、历史/数据库比较、精度/身份/多重集合差异、分批/进度/续跑；不自动写业务库，不把跨时点变化认定为漏同步。
4. Typecheck/Lint/build/root/相关单元与隔离PG集成/基线守卫；具备独立会话后执行限定实时只读验证并保存脱敏结果。没有真实结果不能宣称500已支持或样本审计通过。

## 发布关口

工程/真实只读核验/影子采集/灰度写入/自动Worker恢复分别验收。部署和任何真实业务写入尚未授权。候选需提供迁移兼容、旧50证据不重解释、隔离/回放、唯一owner、未知结果、可信head保全、cleanup=false、回滚及准确SHA。当前不执行上述发布动作。

## 当前恢复点

阶段1开始。已读取实际Python采集、TS校验/队列/会话、数据库及既有业务规则；已请求独立只读会话配置路径，等待期间继续工程。无新真实来源请求、无数据库变更。

## 阶段1工程检查点

共享分页JSON（Python包数据/Node/Browser）已接入目标容量；14文件清单外还核对Bridge HTTP默认100/上限500，改用同一配置。历史selected v1校验、旧恢复证明明确使用LEGACY容量，未来新完整性协议单独使用目标容量。Checkpoint验证原容量、cursor记录版本，禁止混合。

已执行：Python全套214/214；新增异常链/脱敏与分页定向5/5；Node分页/断点/预算4/4及异常证据定向3/3；Typecheck和初始定向Lint通过。第一轮Python9个旧夹具按50切片，却回显请求500，被完整性检查正确拒绝；改为按实际请求容量生成，保留不完整/跨页total变化负例，后全套通过。一次在仓库根目录的unittest发现0项，未计通过。

源码门禁首次发现两份已冻结文档的前向版本缺失（directory-recovery-source-20261110、junto-stage-a-decisions-20261203）；不改旧hash或截图，待本阶段内容commit后增加有真实blob/hash的新文档版本再验。当前不是PR最终PASS。初始server:build通过；后续新增错误类型的最终编译/Lint待同阶段补核。

新增诊断基础类型保留REQUEST/REPORT/CONTRACT/BATCH/SOURCE、规则、实际/期望、原始异常类型及cause链，并对已知秘密/常见认证格式脱敏；这一步尚未替代运行中的采集或持久写入路径。

阶段1最终编译补核：Typecheck、server:build、错误证据类型定向Lint均通过。编译曾发现诊断对象scope/ruleId重复属性（TS2783），已调整展开顺序，强来源错误仍不能降级，定向行为测试通过。完整性/隔离接线仍属于阶段2，阶段1不是可部署成品。

阶段1内容commit `d2ac5328a8afe47f9b20d83ba09ff562269ede93` 已由正式git-delivery单次push并经GitHub独立API核实精确远端HEAD（DELIVERED_VERIFIED，NORMAL）。两份文档新增phase1前向证据，绑定该真实commit/blob；旧证据与截图hash不变。阶段1最后门禁结果随后追加，尚不宣称完整开发/实时验收完成。
