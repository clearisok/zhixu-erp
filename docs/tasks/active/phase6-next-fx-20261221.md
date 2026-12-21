# 第六阶段 · 工作区读取、排单提示和汇率调价

2026-12-21 · [需求 #199](https://github.com/clearisok/zhixu-erp/issues/199) · [第五阶段复现](phase5-fulfillment-20261221.md) · [第三阶段复现](phase3-quote-20261221.md) · [原状态与接力](../completed/2026-12-21-before-phase6)。

## 起点及范围

Codex 转录用户决定，本次会话 2026-12-21 23:16 左右开始核对（上海时间）。用户原话「按照你的规划，继续第六阶段，解决 Next 首屏分页依赖、排单权限提示和跨版本调价范围三个问题，保留所有现有数据和开发成果，暂不部署，也不恢复自动同步。」

核实 main ab855176ee8721ed7e3e049a69850866b9be9269。独立工作树 fix/phase6-next-loading-and-fx-scope 从 main 建立，快进至第五阶段 a345576749c53809462b999f0a171365bdce859f，初始干净。原工作树 feat/quote-workspace-requests 的未跟踪 docs/AINUOKE_DATA_REQUESTS.md 保持 blob 0cef81305e36a89b18261cb0fa1ef1c552abdd40。先前阶段、原 Next 入口及真实环境不动。只使用合成样例。

## 物料对账

[对账判断](../../../features/next-desk/reconciliation.ts)与[风险计算](../../../features/next-desk/readiness.ts)复用已批准表头三种状态。此前表头提示无权而有预计到厂的行显示「未定上线日」。当该行需要上线日期评估时，现在与表头一致。无权限不请求排单，读取失败或订单不符显示「排单读取失败」，仅成功读取本单且没有在排窗口才显示「暂无在排窗口」。已到厂、未发足、待核批次及厂供保留各自结论。未改变其他工作区的备料规则或本区交互。

[单元检查](../../../tests/next-reconciliation.test.mjs)和[Chrome 回归](../../../server/integration/next-fulfillment-ui.integration.test.mjs)覆盖无权、网络失败、重新核对及无在排窗口。1440 与 390 宽度下采购没有调用排单接口。DEMO-670 已发 100、到厂 60、待到 40 套，排单请求失败时仍显示这些事实。恢复后能读到原上线日。独立 HTTP 与界面共 2/2 通过。
