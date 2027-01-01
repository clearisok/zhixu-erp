# 织序 Next · 合同附件防重与侧栏切换

2027-01-01 · main **d53734b2cf7525d6cdc9068258cfd668f0af7c38** · [PR #340](https://github.com/clearisok/zhixu-erp/pull/340) · [#326 v1.3 授权](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8284523259) · [合同附件复核](tasks/active/issue326-batch-review.md) · [#338 导航](tasks/active/issue338-navigation.md)

所有面料和辅料合同按实际附件防重。本人通过固定 192 内网重新核对，唯一生效主单附件明确为零才可继续原来的手动确认。任何附件或清单不明均拦截。发送前再核验，保留原附件确认与回执核实。已上传发票对账、分项授权和草稿防重规则不变。

保留 [#339 侧栏切换](https://github.com/clearisok/zhixu-erp/pull/339)。允许离开后立即切换目标和页头，在正文显示加载状态。连续点击以最后一次为准，保留未保存、提交中、访问权限和出运来源保护。

本次在全部 CI 通过后获准合并和发布 Next。用户自行核实盖章件并确认，取消单号例外。以 [#326](https://github.com/clearisok/zhixu-erp/issues/326) 的实际回执为准。工程复测、发布、启用和用户验收分别记录。

[整合前主线](tasks/completed/2027-01-01-340-sync/main-CURRENT_STATE.md) · [原分支](tasks/completed/2027-01-01-340-sync/340-CURRENT_STATE.md) · [内网条件](features/NEXT_EDGE.md) · [接力](AI_HANDOFF.md)
