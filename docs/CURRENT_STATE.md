2026-12-26 · main **88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2** · [Junto Next 同步 v5 发布授权](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8084075488) · [PR #248](https://github.com/clearisok/zhixu-erp/pull/248)

仅供 Junto Next 组合发布。以线上 bef995c6 的管理员成本核算和出运明细为基底，精确带入 b4c18101 对 88c4dec6 的 23 个非文档文件。保留数据库、成本读取和个人账号原版本。核验配对备份和隔离演练后先更新应用，后更新物料采集服务及探针。实际状态及回退边界见 [#236](https://github.com/clearisok/zhixu-erp/issues/236)。此组合分支不合入主线。

2026-12-26 · main **090dcc294763939730a026ea44bfb4a47fb133ec** · [Junto Next 出运与成本核算](tasks/active/issue242-shipment-items.md#junto-next-组合发布) · [#244](https://github.com/clearisok/zhixu-erp/pull/244) · [#217](https://github.com/clearisok/zhixu-erp/issues/217)

仅供 Junto Next 发布。保留系统管理员成本核算版本 94d6b292，叠加出运 f5201d93。只切换应用，原有采集、个人和成本读取进程独立。不要将此组合分支合入主线。实际发布、备份与验收以 PR 和需求记录为准。

# 织序 Next · 当前状态

2026-12-26 · main **090dcc294763939730a026ea44bfb4a47fb133ec** · [系统管理员成本核算授权](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8082856455) · [本机试算与范围](https://github.com/clearisok/zhixu-erp/blob/85e7defbba0ef051e835d9c25ef5e4734014fa89/docs/CURRENT_STATE.md)

[成本核算](features/COST_TOOL.md) 在 #245 对齐现网物料跟进、分段采集和现有权限。用户已授权 Next 发布，仅限系统管理员。网页和采集服务分开核验，部署和用户验收见 [#217](https://github.com/clearisok/zhixu-erp/issues/217)。

2026-12-26 · main **37676f8aea3113ed00d80f14de373060ca319d9c** · [Next #236 v4](tasks/active/issue236-next-material-recovery.md#v4-目录复用与分开恢复) · [同步保护](features/AINUOKE_SYNC_RELIABILITY.md)

12 月 25 日 13:44 目录唯一性异常使原采集暂停。15:11 核验旧绑定和新增合同后恢复。26 日 08:49 的货运已被应用采用，08:54 物料全部更新。v4 候选仅调整 Next 采集服务。目录在同一会话内双读复用，逐单物料、货运可分别发布和重试。身份、安全与人工暂停保护保留。上线版本、隔离演练及实测见 [#236](https://github.com/clearisok/zhixu-erp/issues/236)。

2026-12-25 · main **f7fc9b39469cbceeae0977275200f2346f07fc95** · [#241 发布记录](https://github.com/clearisok/zhixu-erp/pull/241#issuecomment-8055624099) · [#241 评审时状态](tasks/completed/2026-12-25-before-229/CURRENT_STATE.md) · [#229 与 #246 同步前记录](tasks/completed/2026-12-25-before-246-sync.md)

## 已合入 37676f8a · [PR #246](https://github.com/clearisok/zhixu-erp/pull/246)

[候选 #230 B v2](tasks/active/issue230-material-changes.md) 以独立分支接入连续直采发布、需求确认留痕、个人已读和团队内部备注。物控经理和跟单经理新增独立备注权，原需求编辑权限保持不变。0075 是只向前升级，正式环境需配对备份、离线恢复演练和 quote_trial 限定授权。

业务候选 dd3ee4d5 已完成隔离 PostgreSQL 和 Chrome 验证。权限测试补充后，2d720c85 的[三项 CI](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8058006397)通过。同步后的结果见原 PR。此前评审未操作真实业务库或发起真实采集。[B 独立交付](https://github.com/clearisok/zhixu-erp/issues/230)与此次采集更新分开核对。[A 阶段的验收](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8038651857)继续保留。

## 已发布与待验收

12 月 25 日 12:13，Junto Next 网页切换到 8f6a0188，与主线合并提交的源码树一致。0073、0074 及运行角色授权已核对。物料同步和个人账号服务未重启。12:22 用户确认 Windows 上的[切窗稳定性](https://github.com/clearisok/zhixu-erp/issues/237#issuecomment-8055801178)、[整批到厂](https://github.com/clearisok/zhixu-erp/issues/238#issuecomment-8055801530)及[个人字段组](https://github.com/clearisok/zhixu-erp/issues/239#issuecomment-8055801883)通过。

出运批次与关账中心之间已接入成本核算。新入口使用正式会话、整款成本权限与按账号隔离的历史。原独立工具和预览保留。已在本机新建隔离环境，用指定款重新只读同步，核对了逐厂双口径、来源明细、汇率试算、Excel、手机布局、登录与重启恢复。

[物料采集](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8055597989)独立运行。[V5 部署核对](tasks/active/issue226-demand.md#v5-部署核对)保留 12 月 24 日的版本和演练结果。后续维护须先核实实际挂载、版本和迁移账本。

[个人艾诺科账号](features/AINUOKE_API_SYNC.md)已随 [#227](https://github.com/clearisok/zhixu-erp/pull/227) 进入 main。仅本人能管理连接，无固定八小时上限。上游仍有 HTTP 明文及席位风险。上传助手独立运行，未共享令牌。[首次发布实测](tasks/active/issue221-personal-ainuoke-20261223.md#junto-next-发布实测)已归档，真实员工绑定、席位及续登仍待[本人验收](tasks/active/issue221-personal-ainuoke-20261223.md#本人业务验收)。
