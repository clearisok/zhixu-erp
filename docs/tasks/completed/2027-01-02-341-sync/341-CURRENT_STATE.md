# 织序 Next · 实际到厂核对

2027-01-02 · main **73311721246cfbeae0c3658262a166b67f30b0f2** · [#341 实际到厂](tasks/active/issue341-arrival.md) · [用户批准 v3 与独立快递](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298319892) · [同步范围](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567)。仅在 #341 分支接入原有出运列和弹窗。独立快递先成批，再人工登记日期。核对意见不能解除出库、归属和历史登记限制。待同步最新主线和复测，未合入 main、未部署，正式环境不变。

# 织序 Next · 合同附件防重、报价与国内领料

2027-01-02 · main **418778a833fa632f94588b9d93747387ab1285ba** · [PR #340](https://github.com/clearisok/zhixu-erp/pull/340) · [整合授权](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8296934495) · [合同附件防重](tasks/active/issue326-batch-review.md) · [主线报价与月度核对](tasks/active/issue257-main.md) · [国内领料](tasks/active/issue309-domestic.md)

本人通过 192 内网重新核对面料、辅料合同。主单唯一有效且附件清单完整、明确为空，才可继续原手动确认。报表标记仅展示，发送前再查，上传后保留附件确认与回执核实。任何附件、已有提交或清单不明都拦截重传。

保留 #339 侧栏保护、#313 国内领料和跨日冲销校验、#257 报价细节与月度只读核对。上一版 [Next 发布记录](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8286956783)及[补采回退结果](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8288015563)独立保留。本次不启用额外采集，不改发票、付款、权限或数据结构。

合并以本轮复测和 CI 通过为条件。部署、真实附件只读核对和用户自行确认分别以 [#326](https://github.com/clearisok/zhixu-erp/issues/326) 的实际记录为准。

[原主线](tasks/completed/2027-01-02-340-main/main-CURRENT_STATE.md) · [原分支](tasks/completed/2027-01-02-340-main/340-CURRENT_STATE.md)
