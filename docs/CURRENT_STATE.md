# 织序 Next · 个人订单组 · #232

2026-12-24 · main **24e2190c860a8686ef065b9d6a421c5fc7166a7d** · [实施与验收](tasks/active/issue232-personal-groups.md) · [此前状态](tasks/completed/2026-12-24-before-232/CURRENT_STATE.md)

[此前的 V5 发布](https://github.com/clearisok/zhixu-erp/issues/226#issuecomment-8034460791)、[物料跟进 A](https://github.com/clearisok/zhixu-erp/pull/231) 与 [#232](https://github.com/clearisok/zhixu-erp/issues/232) 分开记录。本分支在 A 上增加个人订单组。物料详情、出运建议、跟进和催料清单先取可见成员并集。选择失效时等待重新选择。分组、成员和版本保存在同一实例的 PostgreSQL，选择只记在本设备的当前账号下。

需要新增 0072 和对应最小运行权限。工程使用隔离临时数据库和合成订单。真实副本未更新，上游 HTTP 风险仍在。下一步独立评审、人工验收和另行授权发布。未合并、未部署，不含团队共享或 #230 的其余阶段。
