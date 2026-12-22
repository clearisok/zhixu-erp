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

## 关键反例与浏览器缩放

- [双来源及权限](../../../server/integration/next-source-boundaries-ui.integration.test.mjs) 在隔离快照将两合同的一票改为 INV-SHARED，保留独立行和另外一条待复核记录。670 同时有本站、GPS 逾期，222 仅 GPS 逾期。按提醒进入各自归属，670 展示拉链，222 展示卡其布。打开本站只看 NB-26080。未关联的 992 和阻断 GPS 请求分别提示未匹配与读取失败。重试后仍是 GPS 的 6 月 10 日排单。测试初稿误选只有报价的 PT-042，核对种子后改用实际有订单且未匹配的 DEMO-992，无需补造业务记录。
- 同一组检查阻断第 51 单所在页。在合同详情保留 GPS 两行，不能新增或显示查重结论。补读成功后买手恢复新增能力。跟单只读，缺少物料查看权限的财务岗位不能打开采购工作区，也不请求 GPS。前后手工台账相同。
- [原生缩放](../../../server/integration/next-native-zoom-ui.integration.test.mjs) 只在临时 Chrome 用户目录预置页面缩放。以窗口宽度、布局宽度、设备像素比 1.25 和视觉视口比例 1 共同验证。测量七种窗口宽度，响应式紧凑模式无展开开关。1440 下检查侧栏展开与收起。另保留[常规及等效缩放测量](../../../server/integration/next-order-toolbar-ui.integration.test.mjs)的排序、搜索、翻页与焦点断言。两类测量分开报告。
