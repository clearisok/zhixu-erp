2026-12-21 · [本地版 v2](features/NEXT_DESK.md)在 feat/weaveops-next 的 3196 端口使用 BoardUI 报价、履约、排单与关账界面。Cargo-GPS 备料提示只读取本机手工台账，保留服务端计算。见[验证、边界及恢复](tasks/active/next-board-20261221.md)与[图文手册](../public/manual/index.html)。未部署或迁移。

2026-12-20 · [报价复核与产品建议](tasks/active/quote-review-20261220.md)已补充款式对比明细、列表与摘要排版、汇率事件历史及品牌选款流程。仅本地验收，不新增迁移。

## 报价工作台 · Junto 基线核对与本地实现

2026-12-20，`feat/quote-workspace-requests` 已完成[17 项本地开发与验证](tasks/active/quote-workspace-20261219.md)。Junto 源码与 `ab855176ee8721ed7e3e049a69850866b9be9269` 统一换行后一致。0068、0069 仅在隔离库验证，待人工验收，未发布或部署。下文保留此前记录。

# 当前：Junto阶段A适配候选，尚未部署

2026-12-03；工程基线为实际远端main **190e452deae52f264474308458f83a41d5fe2d6e**，独立`chore/junto-staging-adaptation`从clean开始。[Issue189](https://github.com/clearisok/zhixu-erp/issues/189) / [本阶段恢复点](tasks/active/junto-stage-a-20261203.md)。旧合并路线/历史日期与结果保留于[原摘要](tasks/completed/2026-12-03-before-junto-stage-a)，既有PR188发布事实以同日已交付记录为准。

本阶段为用户批准的Junto迁移最小适配，不是v2.1功能A。新增明确tailscale访问模型，网关仅绑定既有Junto tailnet IP，内部PG/对象/app无发布端口；PG16.15、app精确镜像与五服务所有权及TLS门禁保留。未来junto公网域名只加入精确allowlist，不配置DNS/Tunnel。原local/staging默认行为保持。

应用源码/布局/依赖/migration未改，构建metadata沿现有公开参数；没有安装、Junto容器、数据恢复、来源请求、旧端写入冻结、Worker或Production操作。Worker停止、selected_source_invalid、cleanup=false与全部旧库/备份/fault保留。正常部署与本地工程结果分开，不宣称Junto已可用。

Junto既有SSH/Tailscale通道已成功；12线程、available约6.39GB/457GB；Docker/Compose未安装、sudo -n需交互，SSD SMART未验证。最新完整数据恢复点仍须在阶段B取得：同日调查643单/9报价/16附件与15对象旧配对分开，不将历史备份冒充当前完整性。

工程检查通过：Typecheck/Lint/build，root1045/1045、发布191/191、运维37/37；仅ops探测最终增量已再验37/37。用户正准备最小受控sudo，尚未验证就绪。

下一步：提交唯一PR供评审，用户单独批准阶段B安装/隔离五服务/最新配对及恢复验收；阶段C正式冻结/切换仍另批。新旧绝不双写，不自动合并或使用不完整旧备份。具体工程、CI及远端状态见任务记录，不用健康接口替代业务/恢复验收。
