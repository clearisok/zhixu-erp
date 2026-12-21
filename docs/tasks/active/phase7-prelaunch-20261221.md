# 第七阶段 · 上线前联合验收

2026-12-21 · [#200](https://github.com/clearisok/zhixu-erp/issues/200) · [样本决定](https://github.com/clearisok/zhixu-erp/issues/200#issuecomment-7917725931) · [原状态与接力](../completed/2026-12-21-before-phase7) · [第六阶段](phase6-next-fx-20261221.md)。

Codex 转录用户决定。上海时间约 23:41 开始本次会话核对。用户原话「按照你的规划，继续第七阶段，开展上线前联合验收，重点核对真实业务口径、历史数据兼容性、权限矩阵和备份恢复能力，保留所有现有数据和开发成果，暂不部署，也不恢复自动同步。」约 23:43 补充「使用仓库已有证据，另列待签收项」。

核实 main ab855176ee8721ed7e3e049a69850866b9be9269。独立工作树 chore/phase7-prelaunch-acceptance 从 main 建立，快进至第六阶段 a7142512669089b116cd3999fa67fa99422446a7，开工干净。原工作树 feat/quote-workspace-requests 的未跟踪 docs/AINUOKE_DATA_REQUESTS.md 保持 blob 0cef81305e36a89b18261cb0fa1ef1c552abdd40。验收范围不包含更改生产行为或权限。

## 来源生命周期与升级边界

- [目录生命周期](../../../server/ainuoke-source/catalog-lifecycle.ts)遵守 D198。旧版 50 条分页和现行 500 条分页的目录即使账号、报表和查询条件相同，也不能直接互证合同消失。[非空升级测试](../../../server/integration/ainuoke-source-deleted-upgrade.integration.test.ts)从 0059 旧结构向前升级，原字段、行及重复次数保持，迁移本身没有追加删除事件。旧采集格式不能证明完整性。同页大小的完整双读在绑定唯一时仅新增一笔来源事件。跨页大小且合同缺失时返回 catalog_lifecycle_scope_changed，发布回滚，旧目录指针、两份订单及原生命周期保留。
- 这会阻断此类历史环境的目录发布。恢复同步前须在获准的目标上核实原始证据的分页大小、完整性与缺失合同，单独评审跨分页的向前过渡和人工核对规则。不得人工改页码、重写历史证据或把缺失当作已删除。未判断线上是否存在此情形。
- [生命周期回归](../../../server/integration/ainuoke-source-deleted.integration.test.ts)将成功路径改用已有可靠双读合成夹具。原测试使用旧格式，并假定首批必定处理全部三单、0070 协议证据表不会追加记录。现在先确认合成队列初始化完成，单独核对每次尝试新增一笔证据，原证据逐行保持。认证失败、单遍缺失、分页不完整、范围错误、物料缺失及重复请求均不能造成误删。两个文件合计 11/11 通过。全程仅 FakeSelectedTransport，未连接艾诺科，也未恢复自动同步。
