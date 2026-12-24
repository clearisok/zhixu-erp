# Next 物料跟进 · 方案 v1 A 阶段 · Refs #230

## 范围和授权

[方案 v1](https://github.com/clearisok/zhixu-erp/issues/230) · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8035248225) · 2026-12-24 21:56 上海时间，来自本次 WeaveOps 会话。

> 按你的方案先实施A阶段，保持现有页面的简洁风格。

只开发、验证 A。用户批准的 V2 变化限 Next 物料详情的「跟进」入口、分组和预览抽屉、到厂提示与关联事件。保留原核对、仅看待确认、出运建议、默认列和布局，不加顶部统计。B 至 D、自动发送、增采、部署、合并与人工验收均不在本次范围。

分支 feat/230-material-follow-up 从已拉取并核实的 origin/main 24e2190c860a8686ef065b9d6a421c5fc7166a7d 开始，初始 HEAD 相同，独立工作树干净。原工作树 feat/quote-workspace-requests 的未跟踪文件 docs/AINUOKE_DATA_REQUESTS.md 保留原地，不随本次交付。

## 验收路径

1. 在 /materials 的「物料详情」点击「跟进」。继承合同范围及原查询。可按供应商或物料分组，按自购待催、差额待跟进、到厂待确认、生产缺料风险或待核筛选。批量粘贴完整合同号和款号，同一编号重复输入不增加数量。仅展示当前范围未匹配的输入，不解释其他订单是否存在。
2. 展开组，点入库缺口或已记到厂，核对事件后返回。两份同料合同需求各 100 米，分别入库 110、90 米，原差额 +10、−10，合计缺口 10。第二份采购 100、已发 60 时仅催第二份。预约 15 和未关联出库 10 仍扣减可发数量，建议可发 5。
3. 入库 98.99 米且其他条件齐备时可催，99 米转为差额。生效需求降至 98、已入库 98 即停止催。需求依据更新、供应商冲突、采购归属不明、单位异常或快照过期时核对原因，清单不含这些行。不同物料或不同单位不合计，缺少可靠规格或料号须分行。
4. 对单家供应商预览，核对所有匹配页、未纳入原因及行数。只复制可证明的采购余量和对应需求缺口，不带价格、内部备注、合同、其他供应商或排单。复制时服务器重新校验，条件、权限、需求版本、数量或来源变化则刷新。无自动发送。
5. 有效需求 100、实记到厂 60 时仍差 40。已发批次均到厂不代表齐套。按预计日补录保留标记，预约、草拟、过期未登记及不可靠批次不证明覆盖。最早适用正式排单结合原提前期判断风险，未排单或缺权限时不返回生产日期、备料期限或排单风险。

## 工程证据

Node 24、隔离 PostgreSQL 16 和本机 Chrome，使用合成订单及现有直采投影，无真实来源请求或业务库写入。npm run typecheck、npm run lint、npm run server:build、npm run build 默认与 Next 会话配置均通过。npm test 通过 1,098 项。专项 96 项通过，含重叠测试，零失败、零跳过。

```sh
node --import tsx --test --test-concurrency=1 server/integration/{next-follow-up.integration.test.mjs,follow-up.test.mjs,follow-page.test.mjs,next-tracking.integration.test.mjs,demand-model.test.mjs,next-tracking-index.test.mjs,direct-freight.test.mjs,gps-model.test.mjs,demand-store.integration.test.ts,direct-freight-ui.integration.test.mjs,gps.integration.test.mjs,material-trial.test.ts} tests/next-{gps,material,readiness,reconciliation,follow}.test.mjs
```

专项需按现有集成环境配置独立 PostgreSQL 工具、Chrome 及 Next 会话构建。用 WEAVEOPS_DRILL_EVIDENCE=1 可保留浏览器证据。首次键盘测试未等待列表就绪且缺少回车文本事件，修正测试输入后两次通过。真实 Chrome 用 1440 像素键盘、390 像素触控模拟检查入口、查款、展开、返回焦点和位置、预览、过期拦截及无排单权限。剪贴板使用替身。12 张合成截图及日志在本机交付目录 issue230-a，截图角标为构建时的基线短号，包含当时的工作树增量。跨页接口用例验证一份预览恰含 57 张匹配采购单，来源和 V5 决定分别变化时旧版本均被拒绝。详见[接口与浏览器](../../../server/integration/next-follow-up.integration.test.mjs)、[分组](../../../server/integration/follow-page.test.mjs)和[数量与覆盖](../../../server/integration/follow-up.test.mjs)。

## 发布与回退

仅复用既有 Next 会话、直采快照、有效订单、V5 需求和正式排单。无新表、迁移、后台任务、凭据或权限调整。尚未进行真实账号或业务数据验收。待另行授权才可上线。若需回退，前后端共同切回此前已验证的 V5 应用包，保留 0071、需求决定和历史、会话、排单及采集进程。禁止回退数据库或重跑初始化。

## 工程交付与发布检查

[工程提交 c1d7be009bbaf8d3f171712ea3cba4893c49f8f7](https://github.com/clearisok/zhixu-erp/commit/c1d7be009bbaf8d3f171712ea3cba4893c49f8f7) 已由送达脚本核实远端完整 SHA，见[检查点](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8035656594)。另用 720 份合成订单的 18,000 条已投影数据检查分页，得到 120 家供应商、25 组物料，单家预览 150 行。仅测内存计算，不含数据库及网络。

首次发布测试在工程提交与证据绑定之间运行，5 个用例发现旧决策摘要或基线与新文档不一致。保留全部旧证据，向前追加 D230-A，登记[四个 V2 页面文件](../../release/ui-changes/issue230-next-follow-up-20261224.json)。npm run check:release-baseline -- --base-sha 24e2190c860a8686ef065b9d6a421c5fc7166a7d 通过，npm run test:release-baseline 复测 191 项全部通过。工程验证与用户认可、真实环境切换分别记录。
