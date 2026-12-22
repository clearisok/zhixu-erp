# Next 管理页直达与订单流程

2026-12-22 · [需求 #212 方案 v1](https://github.com/clearisok/zhixu-erp/issues/212) · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/212#issuecomment-7954548382)

## V3 导航对照与批准范围

用户要求保留截图中的订单中间页，其他模块直接进入各自管理页。北京时间 22:23，本次 WeaveOps 会话针对以下对照确认实施，原话为「批准 v1，按此实施」。仅开发与隔离验证。线上、原始数据、权限设置、采集及 #210 其他建议均不在本次范围内。业务截图仅留在用户会话。

| 旧侧栏 | v1 侧栏 | 直接打开 |
| --- | --- | --- |
| 跟单台 | 跟单台 | 原首页 /workbench |
| 六个环节作为独立入口 | 订单流程 | /workbench?space=orders，只有报价权限时为 pricing |
| 报价试算 | 报价中心 | /quote-center 报价管理与对比 |
| 订单履约 | 订单中心 | /order-center 正式订单 |
| 采购协同、物料追踪 | 物料追踪 | /materials 物料台账 |
| 生产排单 | 生产排单 | /production-scheduling 排单管理 |
| 物流调度、出运批次 | 出运批次 | /transit 出运台账 |
| 经营核算 | 关账中心 | /closing-center 年度关账 |
| 款式档案 | 款式档案 | /styles |

[主导航](../../../components/foundation/app-shell.tsx)、[链接](../../../features/next-desk/flow-model.ts)、[功能说明](../../features/NEXT_DESK.md)与[发布影响](../../release/ui-changes/issue212-next-navigation-20261222.json)。桌面、手机与全局搜索的功能项共用同一份列表。工作区原六页签、明确选单与历史链接继续有效，业务实体的搜索结果仍按原单据定位。

## 工程基线与保护

独立工作树 `feat/next-order-flow-nav` 从已 fetch 及 GitHub 双重核实的 main `6dd3deb22b49dcd79d9c2014afe52411f10ba27b` 起步，初始暂存、未暂存与未跟踪均为空。原工作树 `feat/quote-workspace-requests` 的 HEAD 为 `884f055f29203e6e59dd09dfc9bf333dcaeee36b`，保留其未跟踪的 docs/AINUOKE_DATA_REQUESTS.md，SHA-256 为 `78d79f1bf20355cee87f9a1be065ce4157a0d8183c88f738696030c12ac079fc`。其他工作树保持独立。

截图对应 [bcf9ae2b](https://github.com/clearisok/zhixu-erp/commit/bcf9ae2bf93a687bf4f8dfd49ea255994eb2c076)，与本次 main 之间仅文档及清单有变化。复核旧版隔离构建的工作区模型与浏览器导航共 9 项通过。无数据库、存储、接口或部署配置变更。若需回退，恢复原应用导航增量即可，不回灌数据。

## 验收步骤

1. 在 1440 桌面、收起侧栏和 390 手机视口查看菜单，核对顺序与高亮。进入「订单流程」，从订单履约切至报价试算。再点「报价中心」，应直接看到报价列表和对比入口。依次点击其余管理项，每一项都应直接显示原管理功能。搜索功能名应得到相同目标。
2. 跟单台明确选第二份演练合同后进入物料追踪，应只有本合同的一行。后退，经履约路径进入采购协同，仍为同一行。清除选单后才恢复三行。从单据搜索返回订单流程后核对来源和合同，检查切换经营核算与历史返回不串单。
3. 验证仅报价权限和无可用环节的菜单。买手录入未保存的物料，尝试切换到订单中心，确认提示和原输入仍在。用旧链接核对静态浏览器标题、两份手册及 46 节本机图文。
4. 使用私有 Unix socket 的临时 PostgreSQL 16、合成订单、独立 Chrome 配置和现有 Node 24 运行时。实体手机、用户业务签收、合并及上线另行确认。
