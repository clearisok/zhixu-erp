# 第十二阶段 · #203 方案 v1 A、B、C 批上线前整体验收

2026-12-22 · [方案与验收标准](https://github.com/clearisok/zhixu-erp/issues/203) · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/203#issuecomment-7942628501)

> 按照你的规划，继续第十二阶段，对 #203 方案 v1 的 A、B、C 三批优化进行上线前整体验收，保留所有现有数据和开发成果，暂不部署，也不恢复自动同步。

**范围。** chore/phase12-abc-prelaunch 从已核实的 main `d8e7cd9908b7deed60f0152953153654a8833f18` 建立，初始工作树干净。验收对象为 [#205](https://github.com/clearisok/zhixu-erp/pull/205)、[#206](https://github.com/clearisok/zhixu-erp/pull/206)、[#207](https://github.com/clearisok/zhixu-erp/pull/207) 合并后的同一个 Junto 构建。与运行版本分开。保留原工作树的 docs/AINUOKE_DATA_REQUESTS.md。仅修改测试、验收及交付记录。

## 跨模块连续操作

真实 Chrome 连续操作临时数据库的跟单演练订单。在测试库为合成财务角色补充物料查看权限，不授予采购写权限，其他岗位边界独立复测。

1. 从本站来源的 DEMO-670 单笔毛利 −104.20 元开始，追加模拟成本 50 元显示 −154.20 元。
2. 同一会话搜索 INV-2，命中 DEMO-222。刷新后仍定位卡其布的历史分配，保留「历史已记，日期未录」。
3. 关闭明细，经导航进入采购协同，只显示 222 的 1 行。进入经营核算提示尚未采用成交版本，不显示 670 金额。浏览器后退、再次进入，范围不变。
4. 明确切回 670 后显示 −104.20 元。把 670 的有效分配 ID 拼到 222 物料链接时拒绝定位，抽屉不显示错误合同的分配。

[跨批浏览器测试](../../../server/integration/next-cross-scope-ui.integration.test.mjs) 在 1440、390 宽度通过。前后对比报价、订单、台账、关账和同步相关的 64 张业务表行数及摘要一致，GPS 测试快照未改变。范围限测试夹具，不涉及线上库或用户真实记录。
