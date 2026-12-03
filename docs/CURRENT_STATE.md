# 当前：正式统一main已部署Staging，Worker仍暂停

2026-12-03；PR188由用户明确批准普通合并，实际远端main **190e452deae52f264474308458f83a41d5fe2d6e**。Staging实际公网build-info、app/gateway/objects-tls镜像revision均为该SHA，build staging-main-190e452d。PR184附件修复、原工作台/物料反馈/重读/不回退、存储v2、0061–0067及PR172/173/176代码随完整历史正式进入main；仅对188调用merge接口；GitHub随后将已包含祖先的172/173/176连带标记Merged，Issue174保持Open，未擅自改回状态。[本轮门禁及结果](tasks/active/pr188-staging-release-20261203.md)。

本轮独立chore/pr188-staging-release，只记录发布事实，不改产品代码。新鲜配对备份及异机隔离恢复先于应用切换；原数据库/对象容器和全部卷不变，全部业务行/业务序列/权限/来源引用保全，643订单、9报价、15附件。66份实际SQL至0067与ledger逐一checksum匹配，无pending、无migration执行、无0068。旧库/历史备份和fault继续保留。

main精确typecheck/lint/build、root1044、附件30通过；原精确PR head三CI SUCCESS且main tree相同。正常TLS管理员登录、12核心API+3订单物料读取、5页面、15原文件下载hash通过。完整浏览器烟测未全部通过：成衣出货读取原配置disabled返回garment_read_not_connected/503；原损坏PNG缩略图503仍在。原失败与证据保留，不改测试预期或宣布全量业务验收通过；线上未上传或改业务数据。185–187旧报价问题仍独立。

Worker保持stopped，selected_source_invalid/queued5/unknown0，原历史failed394及最后心跳保留；新main operator仅准备/配对，不创建或启动。原9恢复Gate仅admin_not_paused=false，其余8项true，自动清理false，cron未改。应用健康不代表Worker运行，本次不恢复来源同步。

正式统一基线M已形成；下一阶段A应从精确main190e新分支实施并按独立授权验收，本轮未开始A。Production没有操作。成衣来源启用、PNG及权限/告警后续事项不在本任务扩修复。[旧状态完整归档](tasks/completed/2026-12-03-before-pr188-staging-release)。
