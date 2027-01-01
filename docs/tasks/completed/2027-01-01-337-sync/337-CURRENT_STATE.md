# 织序 Next · 合同与发票上传批次核对

2027-01-01 · main **4bda2aee2c04236652af3d062c1afaf94f83ef19** · [#326 v1.1 上传批次核对](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8278347894) · [授权与隔离验证](../../active/issue326-batch-review.md)

批次报告直接提供只读核对。手动上传用户看到「手动确认上传」。供方名称疑似漏一字时并列显示扫描结果与主单，保留原有单份确认、权限和防重要求。当前为开发候选，正式站已发布的是 [#329](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8277452965)。本次未部署、未改变艾诺科记录。

## 已合入的出运批次页头 v1

2027-01-01 · main **cdeb494d55e31be7f618a50083b83401ae4417ad** · [PR #322 · 出运批次页头 v1](https://github.com/clearisok/zhixu-erp/pull/322) · [整合与发布授权](https://github.com/clearisok/zhixu-erp/issues/321#issuecomment-8277646005)

直采出运批次的全局与单合同页将艾诺科同步时间放到刷新按钮前，移除重复标题与快照日期，保留业务日、延迟和异常提示。非直采页面不变。[显示规则](../../../features/NEXT_DESK.md)与操作权限沿用原批准范围。

[上版 #329 已部署](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8277452965)。本项为第一批四项中的出运改动，整合后须通过测试与 CI，再与同步记录、报价待办、货款观察统一部署。用户另行验收。

[上次主线](../../completed/2027-01-01-322-main/CURRENT_STATE.md) · [原分支](../../completed/2027-01-01-322-pr/CURRENT_STATE.md)
