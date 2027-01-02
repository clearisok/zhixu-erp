# 织序 Next · 国内领料批量补采

2027-01-02 · main **418778a833fa632f94588b9d93747387ab1285ba** · [#309 修订](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8297239544) · [批量补采与故障隔离](../../active/issue309-domestic.md#修订批量补采与故障隔离)

[上次发布](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8286956783)含 #313、#257。国内领料补采曾耗尽请求预算，[回退后原出运已恢复](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8288015563)。本次只修复原出运与补采的先后顺序、覆盖核对及失败隔离，保留报价与月度核对、原始出库、成本、分项权限及手工台账。

九张原报表按原有范围读取和校验。可选证据仅在此后按完整候选款号合批读取。补采不可用时，可信的原出运和同批空证据一起发布，未证实领料继续待核。权限、原报表及发布校验失败仍阻止发布。补采默认关闭。

[修订复测](../../active/issue309-domestic.md#2027-01-02-修订复测)已完成，仅使用合成数据和隔离服务。整合方负责远端检查、合并、统一发布、启用及只读样本核对，用户验收。未关闭需求。

[上次交接](../../completed/2027-01-02-309-repair/CURRENT_STATE.md) · [内网操作](../../../features/NEXT_EDGE.md) · [需求记录](https://github.com/clearisok/zhixu-erp/issues/309)
