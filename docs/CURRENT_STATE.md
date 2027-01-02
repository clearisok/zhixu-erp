# 织序 Next · 物料追踪连续浏览

2027-01-02 · main **bb19c70fa2babb5e1825d23cd9161a2f97fc2965** · [#358 v1](tasks/active/issue358-material-scroll.md) · [Next](features/NEXT_DESK.md) · [接力](AI_HANDOFF.md) · [改动前主线状态](tasks/completed/2027-01-02-before-358/CURRENT_STATE.md)

物料详情与出运建议改为向下连续浏览。物料详情去除三个底部横向定位入口。个人视图、「全部列」、横向滚动、完整合计和全筛选导出保留。滚动时每批最多 25 条物料，批次内容版本不一致时需要重读。跟进抽屉、出运批次和旧接口沿用原分页。

本次仅开发及隔离验证，不改数据库、采集、单位规则或线上服务。首屏数据来自合成负载，实际网络及真实业务体量仍需另行验证。保留主线的 [#345 核算回执](tasks/active/issue335-cost.md)、[#350 出运核对](tasks/active/issue341-arrival.md)、[#336 排单](tasks/active/issue334-production-board.md)与 [#352 视图顺序](tasks/active/issue351-material-views.md)。合并、部署和用户验收分别确认。
