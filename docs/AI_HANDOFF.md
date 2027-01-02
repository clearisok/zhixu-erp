# #341 · 实际到厂核对

2027-01-02 · 基线 `73311721246cfbeae0c3658262a166b67f30b0f2` · [方案 v3](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298272004) · [用户批准，包含独立快递](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298319892) · [接力与验证](tasks/active/issue341-arrival.md)。后端在隔离 PG16 通过首轮成批、后补票号、重复签收拦截、意见更新、权限与并发检查。原有到厂列和弹窗已接入，桌面与窄屏通过改选、独立成批、另行登记、部分出库及旧窗口拒绝。下一步按[同步授权](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567)保留主线和任务分支的记录并复测。未合入 main、未上线。

# 织序 Next · 合同附件防重、报价与国内领料

2027-01-02 · main **418778a833fa632f94588b9d93747387ab1285ba** · [PR #340](https://github.com/clearisok/zhixu-erp/pull/340) · [整合授权](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8296934495) · [合同附件防重](tasks/active/issue326-batch-review.md) · [主线报价与月度核对](tasks/active/issue257-main.md) · [国内领料](tasks/active/issue309-domestic.md)

从干净的 `feat/module-326` · `a678c818f25aff49e35ba975aa5b099120c737db` 同步上述主线。五份文档和发布清单保留双方记录。决策合并依据绑定真实双亲提交。旧基线的[三项检查](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8285190525)只作历史记录。

在隔离环境复测 [v1.3](features/NEXT_EDGE.md) 合同实际附件、本人确认与回执，覆盖单份和混合批次。重新验证报价、领料及原有工具箱功能，全部 CI 通过后合并。核对当前部署、在途任务、备份恢复和回退版本，配套升级网站、个人服务和内网个人端，保持公共采集和已有开关不变。

通过本人现有连接只读核实实际附件，由用户核对扫描件并手动确认上传。部署结果与业务验收分别回链 [#326](https://github.com/clearisok/zhixu-erp/issues/326)。

[原主线](tasks/completed/2027-01-02-340-main/main-AI_HANDOFF.md) · [原分支](tasks/completed/2027-01-02-340-main/340-AI_HANDOFF.md)
