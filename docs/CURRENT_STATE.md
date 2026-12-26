# 织序 Next · 成本核算 V1.1 当前状态

**Junto Next 同步 v6 发布候选** · 2026-12-26 · [本轮授权](https://github.com/clearisok/zhixu-erp/issues/236#issuecomment-8087162038)。仅用于部署，不合入 main。基于实机应用 89b75ad1ef82bda8414ad49bdbd7e3e2be63df41，只叠加 [#256](https://github.com/clearisok/zhixu-erp/pull/256) 的 20 个服务端、采集与测试文件，保留 #217 成本 V1.1 和 #244 出运。按[单合同隔离规则](https://github.com/clearisok/zhixu-erp/blob/5746b5f746c7059bfe630cf4df159e1a4781c943/docs/features/AINUOKE_SYNC_RELIABILITY.md)先升级应用再升级采集，旧应用不能处理隔离清单。[备份、演练与实机验收结果见 #236](https://github.com/clearisok/zhixu-erp/issues/236)。下文为成本核算版本基线。

2026-12-26 · main **fb20208310f30bbaad8f5cc87bfbbb313a5b869c** · [成本核算 V1.1](features/COST_TOOL.md) · [Next 发布授权](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8083880562) · [#245](https://github.com/clearisok/zhixu-erp/pull/245) · [同步 v5](tasks/active/issue236-next-material-recovery.md#v5-业务变化与故障隔离)

[#248](https://github.com/clearisok/zhixu-erp/pull/248) 和 [#244](https://github.com/clearisok/zhixu-erp/pull/244) 已合入主线。保留出运物料核对、按业务变化重采的目录、独立采集服务与健康检查。成本核算仍限系统管理员。同步 v5 的上线与整轮验证由 [#236](https://github.com/clearisok/zhixu-erp/issues/236) 记录。

[两款本机验收](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8083671195) 已通过。联想覆盖当前有效目录的业务款号和工厂款号，按账号补充历史，最多显示 20 项。缺工价显示已知小计，客供辅料单列，运费含部门承担。 [隔离验收](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8084145460) 不代替正式发布或用户业务验收。

用户批准在 CI 通过后发布至 Next。先核实当前应用与独立采集版本、配对备份及隔离演练，持共享发布锁更新应用及成本读取服务。保留独立采集、个人服务、原库、核算历史和权限。实际运行版本与结果见 [#217](https://github.com/clearisok/zhixu-erp/issues/217)。不自动合并 #245 或关闭需求。

[整合前主线](tasks/completed/2026-12-26-cost-before-sync-v5/main-CURRENT_STATE.md) · [整合前评审](tasks/completed/2026-12-26-cost-before-sync-v5/review-CURRENT_STATE.md)
