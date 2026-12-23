# #214 织序物料试用 · 隔离验证

## 方案与授权

2026-12-23 北京时间，本次 WeaveOps 会话用户明确批准 [方案 v2](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7977669504)。[Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7978664101) 的原话如下。

> 批准 #214 方案 v2，按此实施，先用这13份合同验证织序的独立采集和数据清洗，保留所有现有数据，不影响原站和 Cargo-GPS。

范围为 Next 物料试用筛选、读取与比对。保留现有数据、人工确认和跟踪记录。V3 影响限物料追踪、订单流程的采购协同、相关选单和物料搜索。新合同、真实采集、采集方交接、合并与部署另行确认。

## 工程与验证起点

独立分支 `feat/214-next-material-trial` 由已 fetch 的 origin/main `ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c` 建立，暂存、未暂存和未跟踪均为空。原目录 `feat/quote-workspace-requests` 保持在 `884f055f29203e6e59dd09dfc9bf333dcaeee36b`，保留未跟踪 docs/AINUOKE_DATA_REQUESTS.md（SHA256 78d79f1bf20355cee87f9a1be065ce4157a0d8183c88f738696030c12ac079fc）。[PR #213 已发布记录](https://github.com/clearisok/zhixu-erp/issues/212#issuecomment-7956405427)与本次开发分开。

## 两组只读证据

同一组 13 份合同，按受限来源和账号、目录来源 ID、销售合同号、交期识别。取 Next 既有观察批次对应的 6086103 原始目录。指定姓名在三个候选列均精确匹配，交期严格晚于 2027-01-01。字段语义未由此证实，固定此批次，不据任一列扩围。

1. **织序独立采集流程。** 重建 Next 每份合同最后一次有物料的观察，使用 [createSharedPageReader](../../../server/ainuoke-source/shared-content.ts) 校验来源、账号、内容与页清单。将 13 行目录、各合同颜色、IT 物料及补充报表交给[离线传输层](../../../tools/ainuoke-bridge/tests/material_trial_replay.py)。[试用读取器](../../../server/ainuoke-source/material-trial.ts) 只接受单一采集执行方，经织序 SDK、双读、Node 校验和标准投影，沿用 D188 时段。11 月 30 日的 431 行 IT 原始记录得到 297 条需求，465 笔流水匹配单位，单位冲突 0。立即重跑跳过 13 份尚未到期的明细。两次请求使用相同留存数据，无法验证真实登录、当前来源时效、完整线上目录或上游实际分页。
2. **独立清洗与对照。** 12 月 23 日只读核对 Cargo-GPS 成功记录及对应的 6087051 归档。逐合同核对归档摘要、成功批次、合同号、来源 ID、订单明细和数量。使用已按合同拆出的原始报表，保留每一行，按精确合同查询输入织序。将[比较器](../../../server/integration/material-trial-audit.ts)单独应用于投影结果和同批已采用的明细。393 条需求和 2032 笔分项流水的明细归属及数量差异 0，跨合同编号冲突 0。采购、入库、出库按面辅料类别和流水编号核对，出运按唯一出库行校验。353 条需求在对照侧显示单位，织序依据 D190 不把采购单位作为需求单位。该组只有主表，未拿旧批次补表补齐当前单位。
3. **保留测试。** 两组分时点读取，共同需求 287 条。以旧批为已有结果，逐合同模拟接收新投影。3 份合同的 10 条旧需求未出现，新批独有 106 条，原因未知。3 份保留整份上次有效结果待核，另外 10 份通过本项检查。未将两批相加或写入站点。

| 样本 | 织序历史行 → 需求 | 对照行 → 需求 | 采购 | 入库 | 出库 | 出运 | 旧批独有 | 模拟更新 |
|---|---|---|---|---|---|---|---|---|
| 01 | 16 → 14 | 17 → 14 | 14 | 16 | 17 | 17 | 0 | 通过 |
| 02 | 17 → 16 | 22 → 21 | 21 | 22 | 22 | 22 | 0 | 通过 |
| 03 | 29 → 23 | 65 → 26 | 22 | 61 | 61 | 27 | 3 | 保留待核 |
| 04 | 59 → 19 | 69 → 26 | 22 | 65 | 65 | 30 | 0 | 通过 |
| 05 | 36 → 26 | 113 → 29 | 25 | 109 | 109 | 39 | 6 | 保留待核 |
| 06 | 55 → 45 | 67 → 54 | 49 | 55 | 55 | 50 | 0 | 通过 |
| 07 | 89 → 33 | 107 → 43 | 31 | 92 | 95 | 56 | 0 | 通过 |
| 08 | 29 → 23 | 37 → 29 | 27 | 34 | 34 | 29 | 0 | 通过 |
| 09 | 19 → 17 | 29 → 26 | 24 | 25 | 25 | 25 | 0 | 通过 |
| 10 | 22 → 22 | 44 → 38 | 35 | 41 | 41 | 36 | 0 | 通过 |
| 11 | 29 → 29 | 62 → 44 | 44 | 60 | 61 | 48 | 0 | 通过 |
| 12 | 19 → 19 | 32 → 27 | 25 | 30 | 29 | 24 | 0 | 通过 |
| 13 | 12 → 11 | 18 → 16 | 15 | 17 | 17 | 17 | 1 | 保留待核 |
| 合计 | 431 → 297 | 682 → 393 | 354 | 627 | 631 | 420 | 10 | 3 份待核 |

### 工程复验

`node --import tsx --test server/integration/material-trial.test.ts server/ainuoke-source/reliable-capture.test.ts server/ainuoke-source/sync-schedule.test.ts tests/ainuoke-it-material.test.mjs features/ainuoke-material-progress/__tests__/business-facts.test.ts tests/next-gps.test.mjs` 共 43 项通过。测试仅用合成样本，覆盖第 14 份排除、日期和经办人边界、失败隔离、订单身份、重复行、分次入库、货量核对和旧结果保护。原始报表、私有配置和明细不进 Git。

## Next 试用界面与范围

此阶段从首个提交 [94707e16](https://github.com/clearisok/zhixu-erp/commit/94707e16ba4db121bc28d9733614202182edec0c) 的干净工作树开始。保留[上次发布](https://github.com/clearisok/zhixu-erp/issues/212#issuecomment-7956405427)后的数据隔离。受限筛选仅在 hosted Next 的 `WEAVEOPS_NEXT_MATERIAL_TRIAL=1` 时读取独立站点私有目录下的 `material-trial.private.json`，文件须属于服务用户、仅本人可读写，内容对应 [MaterialTrial](../../../server/ainuoke-source/material-trial.ts)。核对来源、账号、指定经办人和当前 13 组来源 ID、合同号与交货期，证据不足拒绝使用。不开启任何同步任务。已在 Next 上以默认只读事务、仅计数方式验证目录和订单映射语句，13 个匹配、13 个有效订单。未安装配置。

- [V3 影响](../../release/ui-changes/issue214-next-material-trial-20261223.json) 与[交互说明](../../features/NEXT_DESK.md)。物料追踪、采购协同和全局搜索的物料项默认只显示试用合同，可切换「全部合同」。显式订单继续只看该单，权限复核、历史记录及其他模块的范围保持不变。
- [浏览器与接口验收](../../../server/integration/next-material-trial-ui.integration.test.mjs)使用独立临时 PostgreSQL、标准种子、合成台账及模拟 GPS。合成示例只开放第二张合同，无真实业务信息。1440 与 390 宽度分别验证 1 行与 3 行切换、跨范围深链接、全量订单选单、物料文本搜索、手工与 GPS、权限、越界分页和错误来源 ID。试验前后台账读取等值。
- 2026-12-23，范围和清洗专项增加私有配置与冲突保护后 44/44。Next 候选构建、Server 编译、类型检查、lint、联合测试 63/63 通过。联合命令见 [#212](issue212-next-navigation-20261222.md)，加入本次试用浏览器用例。首次常规回归在本次决策绑定提交前报告交接文档基线不一致，统一锚点与版本证据后复验。
- 仅供后续另行批准的发布。先核对经办人字段、来源唯一性、旧暂停与队列，完成配对备份及隔离恢复验证。停用筛选只需撤下试用配置开关并重启候选服务。隔离采集不写业务数据，不恢复旧库。用户业务验收、实机、合并、部署、真实采集及切换均另行记录。

## 评审证据

此阶段从已核实远端的 [96c5e1fb](https://github.com/clearisok/zhixu-erp/commit/96c5e1fbdd3e48eb414fd4a66c0ee976e5f27f6d) 干净工作树开始。此提交包含筛选功能和 D214。以它的决策文档 Git blob 新增向前证据，保留 D212 和所有历史截图。按同一 main 完整 SHA 复验。2026-12-23 的结果如下，各组存在重叠。

| 验证 | 结果 |
|---|---|
| 类型、lint、默认与 Next 候选构建、Server 编译 | 通过。构建仍有部分分块超过 500 kB 的提示 |
| 采集、清洗、配置、日期、异常和调度 | 44/44 |
| Next 的临时 PostgreSQL、接口、真实 Chrome 与回归 | 63/63 |
| 未配置试用范围的本机 Next 构建与浏览器回归 | 13/13 |
| `npm test` | 1098/1098，首次 20 个基线失败均已复验通过 |
| `npm run test:release-baseline` | 191/191 |
| `npm run check:release-baseline -- --base-sha ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c` | 通过，13 页、68 项能力、10 个 UI 路径 |

浏览器验收以构建时的代码工作树运行，界面版本角标是当时的 HEAD 94707e16，界面增量收录于 96c5e1fb。桌面和移动宽度分别保留物料追踪、采购协同、物料搜索 3 张合成数据截图。本机核对表包含合同号及 10 条旧需求，仅本地提供，临时原始数据副本已移除。Project #1 字段因现有连接能力限制未更新。

## 自动采集

2026-12-23 北京时间。继续 [PR #216](https://github.com/clearisok/zhixu-erp/pull/216) 的 feat/214-next-material-trial，起点为已核对远端的 090e7f251d9187ca8ff2e430e9394a209ee1bc4d，工作树干净。main 仍为 ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c。

Codex 转录本次 WeaveOps 会话中的用户决定，授权原文及时间见[实际采集](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7980597516)、[姓名匹配](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7980652049)和[同账号独立会话及恢复隧道](https://github.com/clearisok/zhixu-erp/issues/214#issuecomment-7980751594)。

> 批准采集，将艾诺科13份合同以及以后符合要求的合同数据自动采集到next，放入物料追踪

销售合同任一姓名栏命中即可。仅限 Next 增设独立物料同步及相应只读来源，保留已有业务数据、手工台账、旧入口和受限筛选。原站与 Cargo-GPS 不变。没有授权自动合并。私有配置、合同号、姓名和原始报表不入库。

- 首次实测普通登录与目录完整双读成功。每遍两页，706 份中匹配 21 份，覆盖全部 13 个固定样本。旧 Next 目录只含原 13 份。Junto 恢复开机后仅启动已有 Cloudflare 服务，未改开机策略。主机重启后原站容器停止的情况单独记录，不在本次操作范围内。
- 第一阶段，类型检查、Server 编译和 46 项专项通过。覆盖任一姓名、日期边界、一单多栏、新单、资格变动、空报表、缺行、保留最后有效值、读写权限、隔离和重启。
