# 织序 Next · 国内领料批量补采

2027-01-02 · main **418778a833fa632f94588b9d93747387ab1285ba** · [#309 修订](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8297239544) · [批量补采与故障隔离](../../active/issue309-domestic.md#修订批量补采与故障隔离)

原绑定 `feat/module-309` 从干净的 `3d7e8667bd0a0e4709505ef582340fb6383b0ea9` 快进至上述主线，继续同一需求。先核对 [补采故障与恢复记录](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8288015563)，再按[修订说明](../../active/issue309-domestic.md#修订批量补采与故障隔离)复测。

Python 在同一目录、会话和主表请求内一次性暂存本轮候选。Node 完成原出运后才调用补采，异常时不复制旧分类。仍用 v1 证据及原接收、消费校验。实际启用前核对三端版本和开关，观察脱敏的请求数、字节、净执行时间、有效证据行数及降级原因。

[修订复测](../../active/issue309-domestic.md#2027-01-02-修订复测)已完成，仅使用合成数据和隔离服务。整合方负责远端检查、合并、统一发布、启用及只读样本核对，用户验收。未关闭需求。

核心提交 `06dd45db79deb761dc78f0a5ea7d57d571de0c2e`。后续提交只更新发布证据和复测记录。交付进展见 [#309](https://github.com/clearisok/zhixu-erp/issues/309)。

[上次交接](../../completed/2027-01-02-309-repair/AI_HANDOFF.md) · [内网操作](../../../features/NEXT_EDGE.md) · [需求记录](https://github.com/clearisok/zhixu-erp/issues/309)
