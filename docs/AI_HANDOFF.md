# Next · 付款资料核对 #359 v1

2027-01-02 · main **86c6cabd96f541181f629bca32f3e89117808948** · `feat/module-359` · [PR #365](https://github.com/clearisok/zhixu-erp/pull/365) · [方案与验证](tasks/active/issue359-payment-materials.md)

[用户验收与发布授权](https://github.com/clearisok/zhixu-erp/issues/359#issuecomment-8309666728)对应 #365 的 `6688232d26ef518c4ba552239dc6dc9f8ece3cf9`。该检查点起始工作区干净。继续按[主线同步授权](https://github.com/clearisok/zhixu-erp/issues/359#issuecomment-8308693654)纳入 [#364 物料追踪](tasks/active/issue362-material-layout-spec.md)，共同改动仅限文档与发布基线。核对两侧证据、界面影响和实际 CI 后合并 #365。

本次正式发布范围为 #365。现网核实为 `7ec5e885`。物料需求有暂缓部署的独立决定，发布时核对候选与现网的实际差异。保留原权限、配置、数据库与附件，不代用户操作业务。实单、员工可见范围和扫描件兼容性尚未验证。[验收、合并与实际发布结果](https://github.com/clearisok/zhixu-erp/issues/359)分别记录。

[同步前的付款接力](tasks/completed/2027-01-02-359-after-364/before-AI_HANDOFF.md) · [主线物料接力](tasks/completed/2027-01-02-359-after-364/main-AI_HANDOFF.md)

同步提交 `f849e09214b10b0243eab653abae0f61d2900ec4` 的父提交为 `6688232d`、`86c6cabd`。本机复测通过，候选 `8e4ce0d5e802a9ca73045d9ceb35beb761434aaa` 相较现网的 35 个非文档文件与验收版及本轮 PR 的增量逐字节相同。详见[复测和已知限制](tasks/active/issue359-payment-materials.md)。远端提交、同一提交的 CI、合并和部署分别以 [#359](https://github.com/clearisok/zhixu-erp/issues/359) 后续证据为准。
