# 织序 Next · 成本核算接力

2026-12-26 · main **0369a311a7228b809b0d79e70a8960d59ba3c7f8** · [本机授权](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8092951110) · [#217](https://github.com/clearisok/zhixu-erp/issues/217) · [#245](https://github.com/clearisok/zhixu-erp/pull/245)

`feat/217-cost-next-page` 从干净的 `f86f403812b7b0dc3852d7a74f59142f953bbb40` 快进至兼容提交 `889f507707d8fd458c733716ff37cea73a51ea6d`，已包含 #261 主线与 #245 的共同整合结果。未改动原报价工作树。[整合记录](tasks/completed/2026-12-26-before-217-fabric/AI_HANDOFF.md)保留两父版本、决定和验证结果。

本轮按 D217-F 区分三种自购面料缺项。[读取](../tools/cost/read_style.py)与[核算](../server/cost/model.ts)仅在已有权限内只读。实现提交 `1ae839a7f7107815cec787f0bfb9b80e7fbf1d7f`。两款在本机完成只读核算，另有三种状态同屏的 Chrome 回归。详见[状态](CURRENT_STATE.md)及 [#217 记录](tasks/active/issue217-cost-v1-20261223.md)。独立应用与成本读取端须配套更新。本次不部署、不合并主线。
