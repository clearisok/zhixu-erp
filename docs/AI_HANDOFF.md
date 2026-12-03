# 接力：PR188已合并，main已部署Staging，Worker保持暂停

2026-12-03；本轮用户明确批准只合并PR188并部署Staging。PR188普通merge **190e452deae52f264474308458f83a41d5fe2d6e**，远端main及实际公网build-info/三个应用镜像消费者revision均为同一SHA。本次仅对PR188调用merge接口；GitHub随后按已包含的祖先将172/173/176标记Merged（见任务末尾），Issue174仍Open。未操作Production，未开发A。

[任务与完整门禁/限制](tasks/active/pr188-staging-release-20261203.md)。起点独立chore/pr188-staging-release/main190e/clean，checkpoint37d16eda记录合并、新鲜备份与异机恢复；本分支后续仅脱敏交付文档，部署目标一直是main190e，不是文档HEAD。[旧三摘要逐字保全](tasks/completed/2026-12-03-before-pr188-staging-release)。

应用于北京时间13:54:32发布；实际app/gateway/objects-tls image sha256:763369c4e8e82de81c84d6a2b599f8e852af2cbcecd575d973667a38d61e60c6；DB/对象容器ID、所有卷/挂载/原cron精确保留。66份实际migration至0067 checksum全部匹配main，无迁移执行，无0068。643订单/9报价/15原附件保全。

Worker旧459容器仍stopped，新main operator只准备/配对配置，不创建或启动；selected_source_invalid、queued5/failed394/complete46837/unknown0、原heartbeat2026-11-30T03:18:54.819Z、全部fault保持。原9Gate仅admin_not_paused=false，其他8项true；自动清理false，源请求0。不得借本次部署恢复或清pause。

main190e精确离线typecheck/lint/前后端build PASS；root1044/1044、附件API/客户端专项30/30零skip；d3df三Hosted CI SUCCESS与main tree精确相同，原存储/Worker/Chrome证据保留各自版本。真实Staging登录与12核心API、3订单/物料读取、5页面、15原附件下载/hash通过；完整browser烟测最终因未配置的成衣来源503及原坏PNG缩略图503未全通过，原失败保留，不能称全面验收PASS。没有改预期/跳过旧测试或真实业务测试写入。

发布入口曾因app_users_id_seq106→107门禁停止。只此认证序列按未变化bootstrap INSERT ON CONFLICT消耗1，业务序列/用户/权限/角色成员/全部业务行精确相等；审查后续执行，未reset序列或重复部署。

部署前最新配对20261203T053126Z-bfbf42fb已异机完整恢复147表/序列/附件。部署后main配对20261203T055945Z-bf859864、manifest10f7c27a3a3679c5f7c2ba58ee901ffc6974453aa3fbe7cdf4697ec5931c3730已异机核对全部59文件181541140bytes，并于UTC06:05:38完整恢复147表/序列/15附件和引用通过。旧库/全部备份和失败原件保留；回退只能兼容性核实后旧应用镜像+当前DB，不旧库覆盖新写入。

正式基线M已经形成，A可从精确main190e另建独立分支，但本轮未授权A开发。成衣来源读取启用、坏PNG及此前185–187问题均独立，不扩大修复。
