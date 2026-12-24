# Next 物料追踪 · 个人订单组 · Refs #232

## 批准与边界

[方案 v1-P](https://github.com/clearisok/zhixu-erp/issues/232) · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/232#issuecomment-8037335287) · 2026-12-24 23:08 上海时间，来自本次 WeaveOps 会话。

> 批准 v1-P，个人独享，同一账号跨设备同步（推荐）

本次 V2 只在 Next 物料详情、出运建议、跟进和催料清单增加个人订单范围、管理和组外查找。保留单合同深链、原核对、原分页模式和人工选择。未批准 v1-T 或其他页面改版。未采集、未合并、未部署，无真实账号业务验收。

- 已核实 main 24e2190c860a8686ef065b9d6a421c5fc7166a7d，新建 feat/232-personal-order-groups，起始工作树干净。核实 [#231](https://github.com/clearisok/zhixu-erp/pull/231) 是其两提交线性后继，独立任务分支快进至 eb9c677a0300cdda61412058201406c335ff3930 后工作树干净。#232 的开发增量从此开始，未改原分支。若 #231 未合入，面向 main 的 PR 包含它的两个前置提交。
- [页面规则](../../features/NEXT_DESK.md)、[决策](../../DECISION_LOG.md)、[本机偏好](../../features/DATA_LIFECYCLE.md)。组和成员由同一实例的 PostgreSQL 保存。仅用有权限的完整目录在本机匹配粘贴数据，确认提交的成员由服务端重新验证。关闭或取消不写入。权限撤销或换账号时关闭旧编辑器。

## 验收路径

1. 有物料读取权的本地版用户进入 `/materials`，点「编辑订单组」。合成目录中首批加入 DEMO-670、DEMO-222，补单粘贴 DEMO-222、DEMO-992 和未知编号。只勾选唯一命中，重复只勾一次。按品牌、状态和关键词筛选，两边全选只操作筛选结果。复制其他组预览新增与重复，取消不改源组。组内重名、空名应阻止保存。
2. 同时点首批和补单得 3 单。按款、平铺、出运建议、跟进和催料预览应一致。物料缺口逐单计算，样例缺口分别为 10、20、30 米，合计 60 米。云杉织造只含 PO-101 至 PO-103，跨组重复只计一次。搜索 DEMO-318 可主动临时查看并返回原组。选择未分组只有 DEMO-318。新建空组显示零行。超过 3 组时「更多组」可搜索并预览。
3. 刷新恢复本机选择。另一浏览器登录同一账号可见已存组，默认选择全部。切换账号不可读取或编辑原用户的组。另一会话删除选中组，旧页重载应阻止全量查询。版本或可见身份范围变动时拒绝旧保存。失效催料预览不能复制。删组不会删除订单或影响其他组。
4. [实机脚本](../../../server/integration/next-personal-groups.integration.test.mjs)使用隔离 Chrome、桌面键盘和窄屏触摸。[物料范围](../../../server/integration/next-group-scope.integration.test.mjs)、[权限与并发](../../../server/integration/personal-order-groups.integration.test.mjs)及[匹配](../../../tests/next-order-group-matching.test.mjs)可在合成环境复核。

## 发布边界与回退

新建副本清单追加 0072，运行角色仅在授权配置阶段获得所需表权限。升级现有实例要另行授权并先备份、核实迁移与权限。审计仅追加，不进入共享归属预览。上线前需验证真实目录规模及现有运行账号权限。若需要回退，停止组写入并恢复原应用包，保留新增表、审计、关联及其他人工数据，不执行清库或重跑初始化。旧二进制的归属核对可能将新外键视为未知，应保留本次外键识别逻辑或暂停归属操作，不能跳过未知外键保护。

## 工程与发布检查

[工程提交 9523bead48c124669fafc44b73ddd4bca2c7d6e0](https://github.com/clearisok/zhixu-erp/commit/9523bead48c124669fafc44b73ddd4bca2c7d6e0) 已由交付工具核实远端完整 SHA，见 [#232 进展](https://github.com/clearisok/zhixu-erp/issues/232#issuecomment-8037726817)。增量基点为 #231 的 eb9c677a0300cdda61412058201406c335ff3930。线性保留其发布记录，另附[本次 9 个 V2 路径](../../release/ui-changes/issue232-next-personal-groups-20261224.json)。

- macOS、Node 24.24.0、npm 11.6.2。类型检查、ESLint、默认和 Next 客户端构建、服务端构建通过。使用已有 Next 工程构建参数，未运行真实副本初始化。0072 在临时 PostgreSQL 中完成权限、迁移、再次启动和旧证据回归。应用角色仅能追加私有审计并读取版本，不得查看审计详情。
- 隔离专项 108 项通过，另在编辑器增加焦点换号保护后重跑个人组接口、跨视图和 Chrome 实机三组 10 项通过，范围重叠。两份独立浏览器配置、两个账号、1440 和 390 像素的合成订单共 9 张截图随本次对话交付。首轮实机脚本等待焦点不足，改为等抽屉就绪后操作。工程截图取自提交前的对应工作树，页脚显示前置提交，不是已部署版本。
- 专项复现需先构建 Next 客户端、配置隔离 PostgreSQL 和 Chrome，再运行下列命令。

```sh
node --import tsx --test --test-concurrency=1 server/integration/{next-personal-groups.integration,next-group-scope.integration,personal-order-groups.integration,next-follow-up.integration,next-tracking.integration,next-tracking-index,follow-page,follow-up,demand-model,direct-freight,gps-model}.test.mjs server/integration/{migration-activation,normalization-full-evidence,demand-store,ainuoke-catalog-upgrade,ainuoke-storage-v2}.integration.test.ts server/integration/next-demands.test.ts tests/next-order-group-matching.test.mjs
```

- 追加 D232-P 后，历史 Git 证据 763 项，共 67,287,652 字节去重内容。发布自测的单次批量读取超过原定 64 MiB。仅在测试夹具中把文档与其他证据分两批读，逐项比对完整原始摘要及键集合。原读取器、生产检查、历史条目、截图和每批上限保持不变。首次分批后 18 项断言指出新增说明改变了冻结的检查手册，故说明保留在本任务，已核对原手册无差异。
- 最终复测 `npm test` 1,104 项、`npm run test:release-baseline` 192 项均通过，零跳过。两者与专项检查范围重叠。`npm run check:release-baseline -- --base-sha 24e2190c860a8686ef065b9d6a421c5fc7166a7d` 核对 13 页、68 项能力及 11 个界面路径，包含 #231 的先行文件。仅源码和证据检查，不代表真实部署或用户验收。
