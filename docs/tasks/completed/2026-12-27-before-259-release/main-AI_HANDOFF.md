# 织序 Next · 成本核算接力

2026-12-26 · main **2fc11be02cf05ac1d5dc6ba1734baba15274d270** · [#217](https://github.com/clearisok/zhixu-erp/issues/217) · [#245](https://github.com/clearisok/zhixu-erp/pull/245) · [本机授权](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8092951110)

`feat/217-cost-next-page` 从干净的 `42fba88582c1c1f50b762b5139edf0db3bcfd6e0` 同步以上主线。保留 D217-F、D204-V5、D230-C1 及 D230-C1.1 和两边的发布证据。核对[成本入口](../server/app.ts)与同版调价接口、[本机启动](../scripts/next-local/server.cjs)的成本验收隔离及调价开关。

自购面料三种状态的实现为 `1ae839a7f7107815cec787f0bfb9b80e7fbf1d7f`，见[状态](CURRENT_STATE.md)及 [#217 记录](tasks/active/issue217-cost-v1-20261223.md)。此次仅同步 #245，不合入主线，不部署。后续发布需另获授权，核对现网版本、应用和成本读取端的配套关系，保留系统管理员限制。

[同步前主线](tasks/completed/2026-12-26-before-245-sync/main-AI_HANDOFF.md) · [同步前 #245](tasks/completed/2026-12-26-before-245-sync/pr245-AI_HANDOFF.md) · [#230 出运跟进](https://github.com/clearisok/zhixu-erp/issues/230) · [#204 汇率调价](tasks/active/issue204-fx-ledger.md)
