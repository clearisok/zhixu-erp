# 恢复点：Issue192订单中心性能，只读诊断Phase D1

2026-12-06；main基线 **ab855176ee8721ed7e3e049a69850866b9be9269**，成功fetch，12月6日ls-remote同SHA；branch `chore/order-center-performance-diagnosis`，起点clean。[报告/方案v1/限制](tasks/active/order-center-performance-20261205.md)、[证据JSON](tasks/active/order-center-performance-20261205.evidence.json)、[Issue192](https://github.com/clearisok/zhixu-erp/issues/192)。本阶段只改诊断脚本/文档，不改应用/UI/SQL；旧摘要[原样保全](tasks/completed/2026-12-06-before-order-performance)。

Junto正式构建已实读190e452deae52f264474308458f83a41d5fe2d6e、643订单/1773颜色。主要瓶颈为 `attachOrderAlerts`：独立只读探针5.60秒，prepare3.80秒/506查询，目录还原101次/1313分块行；CPU采样集中目录适配/canonical/hash/克隆。基础repository5次115–117ms，不能据此声称完整API或页面达标；已有浏览器订单API一条5.64秒。池/锁采样未发现等待，生产app内部pool acquire未直接埋点。

IAB正式入口TLS正常，旧会话隔夜过期，切页401后回登录，已请用户自行登录；不索取密码/Cookie。三场景各5次、精确React/解析/转换与优化后对照待补。临时诊断fetch/Observer和Network/Performance采集已恢复/关闭，登录页留作handoff。Chrome附着network policy失败、CDP new-document方法不支持，均不是正式服务故障。

方案v1具体范围已写报告：请求内/RR中按完整source/account/capture/content证据去重还原及目录适配、逐单授权/身份/hash/时效保持，前端15秒总超时/重试/加载中。未获得具体v1实施批准前不改实现；跨请求TTL/SWR、COUNT/LATERAL重写、索引/池配置暂不做。新环境、真实备份复制、合并/部署另批。

本轮未动Worker/cleanup/艾诺科/正式服务/M5采样/Production/DNS/Cloudflare。#189/Draft PR191仍为独立迁移/M5工作；不引用本分支来宣布其观察完成。

第三次探针确认：101次capture为80组参数，101次chunk仅8组，100次物料正文为50组；不同capture的元信息和时效不能合并。完整响应hash与前次一致，详[重复证据](tasks/active/order-center-performance-20261206-repeat-proof.json)。五服务healthy/零重启、业务版本不变。

Issue192自动加入Project，先前gh GraphQL Status更新连接超时，复读仍Idea；Issue评论明确Research授权与证据。不要重复失败GraphQL通道或把状态当批准。脚本语法/只读实跑、JSON/原件/链接/manifest深比较与diff PASS；指定main的release源码门禁Windows及同提交Linux均PASS（13页/68能力/0 UI变化），Linux完整release专项191/191 PASS、0跳过、约193秒。[检查账本](tasks/active/order-center-performance-20261206-validation.json)保留首次Linux启动换行错误及Windows约30分钟后仅停止本任务重复worker的未完成结果；Windows20个responsive通过、release文件级终止1失败，不能写Windows全套PASS。

诊断检查点d9d949ff0b70dab69ed82d8c9c0a116d03e67526已由统一git-delivery工具正常push1次并核实精确远端SHA，DELIVERED_VERIFIED。Git通道NORMAL与先前失败GraphQL分开。当前诊断工程门禁通过，应用优化未开工；仅以文档/证据/检查账本最终提交与独立PR收口，精确远端和PR在Issue192回链，不合并/部署。v1实施批准与用户重新登录仍待取得。
