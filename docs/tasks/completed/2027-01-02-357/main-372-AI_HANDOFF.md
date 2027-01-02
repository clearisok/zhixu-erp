2027-01-02 · main **949da6ee67368e2b51edbc1329ba3114cf0bcced** · [#371 恢复演练治理 v1](../../../features/NEXT_DRILL.md) · [范围与限制](https://github.com/clearisok/zhixu-erp/issues/371#issuecomment-8309709609)

分支 `feat/module-371`，从干净基线独立开工。受管演练使用 [宿主机入口](../../../features/NEXT_DRILL.md)，旧记录不接管。合成容器已复现退出超时并验证正常关库和异常保留。只部署自动停库与七天报告，任何删除须用户另行决定。

隔离验证包括 Linux 19 项、上层退出后仍在运行的下层任务保护、实际 PostgreSQL 连接保护、临时服务正常退出、失败保留、时段和授权撤回。仅在合成目录运行移除测试。首个检查点 `6d50cf4981e3c1f259f13a44a66007c480873a28`，决策证据 `ff0abd46923f3d2a4ba14e1c30333a62cdb6c8ba`。

从初始基线 `86c6cabd96f541181f629bca32f3e89117808948` 同步 [#365](https://github.com/clearisok/zhixu-erp/pull/365)。原 [#372](https://github.com/clearisok/zhixu-erp/pull/372) 提交 `d7a0c4fb73248d3e65c198fe81f0efd629b16028` 已在隔离环境用同版个人服务与空状态验证退出和保留。付款资料与演练治理各自按批准范围发布。仅安装 [#371](https://github.com/clearisok/zhixu-erp/issues/371) 运维组件，合并前复测整合版本。

# Next · 付款资料核对 #359 v1

2027-01-02 · main **86c6cabd96f541181f629bca32f3e89117808948** · `feat/module-359` · [PR #365](https://github.com/clearisok/zhixu-erp/pull/365) · [方案与验证](../../active/issue359-payment-materials.md)

[用户验收与发布授权](https://github.com/clearisok/zhixu-erp/issues/359#issuecomment-8309666728)对应 #365 的 `6688232d26ef518c4ba552239dc6dc9f8ece3cf9`。该检查点起始工作区干净。继续按[主线同步授权](https://github.com/clearisok/zhixu-erp/issues/359#issuecomment-8308693654)纳入 [#364 物料追踪](../../active/issue362-material-layout-spec.md)，共同改动仅限文档与发布基线。核对两侧证据、界面影响和实际 CI 后合并 #365。

本次正式发布范围为 #365。现网核实为 `7ec5e885`。物料需求有暂缓部署的独立决定，发布时核对候选与现网的实际差异。保留原权限、配置、数据库与附件，不代用户操作业务。实单、员工可见范围和扫描件兼容性尚未验证。[验收、合并与实际发布结果](https://github.com/clearisok/zhixu-erp/issues/359)分别记录。

[同步前的付款接力](../../completed/2027-01-02-359-after-364/before-AI_HANDOFF.md) · [主线物料接力](../../completed/2027-01-02-359-after-364/main-AI_HANDOFF.md)

同步提交 `f849e09214b10b0243eab653abae0f61d2900ec4` 的父提交为 `6688232d`、`86c6cabd`。本机复测通过，候选 `8e4ce0d5e802a9ca73045d9ceb35beb761434aaa` 相较现网的 35 个非文档文件与验收版及本轮 PR 的增量逐字节相同。详见[复测和已知限制](../../active/issue359-payment-materials.md)。远端提交、同一提交的 CI、合并和部署分别以 [#359](https://github.com/clearisok/zhixu-erp/issues/359) 后续证据为准。
