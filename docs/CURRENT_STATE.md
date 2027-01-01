# 织序 Next · 工具箱授权与合同复核

2027-01-01 · main **07dfbdc9aedeb372cf85b5f698d41f80a7dac073** · [#326 工具箱逐人授权与合同核对](tasks/active/issue326-toolbox-grants.md) · [#329 整合与发布授权](https://github.com/clearisok/zhixu-erp/issues/326#issuecomment-8276756893)

系统管理员在用户管理中独立授予合同及发票上传、发票对账生成付款单草稿。新增用户默认关闭，原两人沿用已核实的权限范围。仅本人账号和指定内网，确认单份或本批后才上传。收票草稿须独立确认，不送审、不付款。开票需求的两种入口与权限保持不变。

历史合同在当前连接缺少有效核对时标记待复核，不显示旧的附件结论，不计入可上传数量。单份或本批只读核对后须再次确认。保留 #327 物料分色和排序、#330 采购入库差净数及 [#332 个人连接更新](https://github.com/clearisok/zhixu-erp/issues/332#issuecomment-8276204727)。空闲不触发重新登录，真实断连、撤权和上游到期仍生效。

#329 发布需通过整合版 CI。首次切换先备份并排空在途操作，显式应用 0084 与运行角色授权，配套升级网站和个人服务并核对原两人的权限。业务验收和发布结果见 [#326](https://github.com/clearisok/zhixu-erp/issues/326)。

[整合前的工具箱记录](tasks/completed/2027-01-01-329-326/CURRENT_STATE.md) · [整合前的主线记录](tasks/completed/2027-01-01-329-332/CURRENT_STATE.md)
