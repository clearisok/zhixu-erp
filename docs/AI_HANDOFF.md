# #214 Next 物料追踪 · 2026-12-23

`feat/214-next-material-trial` · main `ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c` · [投产范围及证据](tasks/active/issue214-material-trial-20261223.md#自动采集) · [先前接力](tasks/completed/2026-12-23-before-issue214/AI_HANDOFF.md)

[PR #216](https://github.com/clearisok/zhixu-erp/pull/216) 继续原 090e7f25。fbe71f6a 已核实远端，D215 扩展为当前及后续同条件合同。独立实采 21 份中 20 份取得 531 条，1 份空报表待核。含原 13 份的 393 条。Next 原数据库与附件已配对备份并通过独立恢复校验。仅 Next，不接管 Cargo-GPS。未合并。

类型、lint、46 项专项、浏览器 2 项、常规 1098 项、发布基线 191 项通过。97dfc54b 已核实远端。Next 构建、64 项联合与恢复库的 6 项权限拒绝通过，独立进程已启动。Junto Next 已切换至应用 97dfc54b 与健康检查 bdbfa14e。双备份和双恢复、切换后比对及公网核验通过。用户补充 D216，按销售合同交期严格晚于 2026-12-01。采集服务 fc6cfa4b 于 14:14 [自动更新](tasks/active/issue214-material-trial-20261223.md#自动轮次核验)，匹配 25 份，24 份共 686 行，1 份空报表留待复查。需求单位仍待核实。Project #1 写入能力仍受限。

[改版 P0](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7982399137) 继续同一分支，起点 276fd3e1，干净。仅 Next。D217 清洗和附加依据已完成，48 项专项、类型、Server 编译和 lint 通过。采集端 6c825884 已核对远端并于 14:40 上线，14:50 独立自动采集 686 行，567 行有参考单位。新旧存档交叉读取通过。[分组和催料](features/NEXT_DESK.md)应用 ef58cd67 已核对远端，15:01 仅切换 Next 网页。专项 50、联合 64、常规 1098、基线 191 及构建均通过。[备份、禁网演练、生产只读复核与公网双宽度验收](tasks/active/issue214-material-trial-20261223.md#p0-网页上线核验)通过。113 行自购待催中 76 行未见入库，另有 221 行待核对及 1 份空报表。只提示，不发消息。现有数据及两站状态保持，未合并或代签。

## #219 Next 个人报价与跨页布局

[批准、分支及 U1 结论](tasks/active/issue219-next-quote-workspace-20261223.md) · feat/219-next-quote-workspace，承接 41d3e85b。个人归档接口、列表隔离及审计已完成。类型、lint、Server 编译、隔离双账号 API 测试和 main ed3537f2 的源码守卫通过。待接入页面，不上线。
