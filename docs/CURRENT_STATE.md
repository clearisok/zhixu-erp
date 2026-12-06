# 当前：订单中心性能诊断；正式业务190e保持

2026-12-06；本任务main基线 **ab855176ee8721ed7e3e049a69850866b9be9269**，成功fetch并于12月6日ls-remote复核；独立 `chore/order-center-performance-diagnosis` 从clean开始。[Issue192](https://github.com/clearisok/zhixu-erp/issues/192) / [实测与方案v1](tasks/active/order-center-performance-20261205.md) / [脱敏证据](tasks/active/order-center-performance-20261205.evidence.json)。迁移前摘要[逐字归档](tasks/completed/2026-12-06-before-order-performance)。

正式Junto `https://100.125.216.46:18444` 的实际业务构建仍 **190e452deae52f264474308458f83a41d5fe2d6e**，643单/1773颜色。此前迁移/M5由[Issue189最新实测评论](https://github.com/clearisok/zhixu-erp/issues/189#issuecomment-7433818433)及Draft PR191分别追溯；本任务不将迁移运维HEAD冒充业务升级，也不重新裁定M5是否完成。

主瓶颈已定位在列表API的物料提醒后处理：已有浏览器API约5.64秒、首字节5.60秒；独立正式源码只读探针基础列表约130ms、提醒约5.60秒，其中prepare约3.80秒，506次数据库调用、目录读取101次/1313分块行。CPU热点为目录适配、canonical/hash、克隆；基础COUNT/列表5次repository仅约115–117ms。池上限10，采样1个空闲应用连接、锁等待0；未直接测得生产应用内部pool acquire，不能排除历史全部慢SQL。证据维度和采样开销见任务。

源码另确认加载摘要/分页使用初始0，列表/会话请求无总超时。当前只读缓存不是完成结果的SWR缓存；尚未证实额外重复HTTP。方案v1优先同一请求/RR快照内按完整证据去重，保留逐单授权、身份/完整性和时效检查，并补超时/重试与加载状态；**尚未批准或实施**，没有修改应用/UI/SQL/权限/业务规则或数据库配置。

浏览器入口可达，隔夜会话过期后真实401返回登录，等待用户自行重新登录。首次/切回/刷新各5次、精确前端分段与优化后对照尚未完成；不能宣布P95或1秒目标达成，也不能申请生产部署。诊断源码门禁Windows/Linux通过，Linux release191/191通过；Windows专项约30分钟未完成后仅停止本任务重复worker，限制与首次Linux启动换行错误保留，不写Windows全套PASS。诊断检查点d9d949ff已精确送达，最终收口见任务与AI_HANDOFF。

Worker/cleanup/艾诺科/正式服务/M5采样、DNS/Cloudflare及另有Production均未改。索引、ANALYZE、migration、业务镜像升级及新环境/真实备份复制没有执行。下一步补浏览器基线、评审并批准具体v1本地范围；候选测试通过后才单独申请部署。Issue保持Open，Project状态因先前GraphQL连接超时仍Idea；Issue明确记录已授权只读Research，不能将状态当授权或完成证明。
