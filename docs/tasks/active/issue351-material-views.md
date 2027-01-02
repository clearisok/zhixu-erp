# Next 物料详情 · 显示字段 · Refs #351

## v1.1 文案和交付范围

[Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/351#issuecomment-8300220098)，来源为 2027-01-02 13:51（Asia/Shanghai）本次对话。

> 等 CI 全部通过后，将 #352 合入主线，暂时不要部署。

> 不需要全部26列，需要全部列。

物料详情的最后一个按钮只显示「全部列」。此前的自建视图、更多字段组和选中状态不变。点「全部列」后仍显示并导出所有 26 个字段，继续使用原接口参数。核对零个、一个及多个自建视图的顺序，刷新、删除最后一组和导出结果。以下 v1 截图仅记录改名前的版本。

![常规跟料在前，全部列在末尾](issue351-images/v11-views.png)

本机 Chrome 隔离构建使用合成订单和临时数据库。[无自建视图](issue351-images/v11-all-only.png)时只有「全部列」。[桌面选中自建视图](issue351-images/v11-desktop.png)时「全部列」仍在末尾。[手机多视图](issue351-images/v11-mobile.png)下「更多字段组」在「全部列」之前。截图保留构建时的页脚版本，未覆盖旧证据。

从干净的 `feat/351-material-views` · `b14f3c40f85fcd678420d839fa9b048f81a034f4` 同步已合入 [#349](https://github.com/clearisok/zhixu-erp/pull/349) 的 main `1728959f396ab442df32af9f2e438147b75785d0`。保留两边的决策、索引和[状态与接力记录](../completed/2027-01-02-352-sync-349/)，发布自测沿用主线每批 64 项的读取方式。仅 [#352](https://github.com/clearisok/zhixu-erp/pull/352) 最终提交的 CI 全部通过后可合入 main，不部署。

同步提交 `d6794bf02fda8a1c09a7ae15ae60951b3b2d324b` 保留 D348、D351 及双方原始证据。此后追加 `mergeOf` 记录，核对合并后的决策日志。发布基线以新 main 核对，界面仍仅变更 [MaterialDesk](../../../features/next-desk/material-desk.tsx)。

v1.1 已通过类型检查、lint、默认和 Next 前端构建、服务端构建、全量测试 1,169 项、发布自测 192 项、PR 基线解析 19 项及下列物料相关专项 35 项。各套件有重叠，无跳过。另用 Chrome 选中「常规跟料」，核实按钮文字与位置，切到「全部列」可见 26 个表头。Excel 回读也保留 26 列。最终 CI 和合并回执见 [#351](https://github.com/clearisok/zhixu-erp/issues/351)。

### 同步逐单物料变更

等待 CI 时主线合入 [#356](https://github.com/clearisok/zhixu-erp/pull/356)。按[同步与复测决定](https://github.com/clearisok/zhixu-erp/issues/351#issuecomment-8299897079)，从干净的 `feat/351-material-views` · `560e8f1e486254b49ae718d9148d57cb62ce29cd` 同步 main `c8a6168f460c973108d1c5bacf983ab70b4f3233`，形成 `207fc7ea8acfa982cc5d25c938a6ab966e8b3f9a`。合并索引和决策，保留两侧的发布证据并[归档状态和接力](../completed/2027-01-02-352-sync-356/)。核对两个父提交，物料界面、导出逻辑和逐单物料处理各自保持原样。

复跑[申购拆合](../../../server/integration/material-reconciliation.test.ts)与[逐单模拟同步](../../../server/integration/next-window.test.ts) 16 项通过。重新通过类型、lint、默认与 Next 前端构建、服务端构建、全量测试 1,169 项、发布自测 192 项、物料相关专项 35 项和 PR 基线解析 19 项。核实 #356 所在 main 的发布基线检查通过，涉及 1 个界面文件。合并条件仍以最新提交重新触发的全部 CI 为准，暂不部署。

## v1 原始要求与历史对照

[现有功能改进 v1](https://github.com/clearisok/zhixu-erp/issues/351) · 2027-01-02 12:55（Asia/Shanghai）。Codex 转录用户决定，来源为本次对话中的文字指令及视图栏截图。版本号用于追溯本次改动，原截图未上传。

> 这里将前三个默认的去掉，然后将全部列放在用户自己创建的视图之后，就是放在尾部。

原图依次为「常用列、入库、出运、全部 26 列、自建视图」。改为「自建视图、全部 26 列」。多个自建视图保留原顺序和「更多字段组」。移除表格底部的「回到常用列」，保留宽表定位和单据事件。

![自建视图与全部列的顺序](issue351-images/views.png)

## 范围与复核

从干净的独立工作树建立 `feat/351-material-views`，初始 HEAD 与核实的 main 均为 `4ecbfdbb3f5131225794f95832bf8d9ac76d48d9`。只改 [Next 物料详情](../../../features/next-desk/material-desk.tsx) 的字段视图。服务端仍兼容原导出请求，个人定义、名称校验、账号隔离、本机键、订单范围和数据计算不变。回退前端即可恢复旧入口，无需迁移。未授权合并、部署、真实采集或用户验收。

1. 打开物料追踪 → 物料详情。[无自建视图](issue351-images/all-only.png)时仅显示「全部 26 列」。在物料设置中保存字段组，[桌面](issue351-images/desktop.png)上可直接选择，刷新后恢复。切回全部列后再刷新仍显示全部列。
2. [手机上的多个长名称](issue351-images/mobile.png)保留前两个快捷按钮，其余通过「更多字段组」切换，末尾为全部列。删除最后一组或在另一会话删除当前选择后，恢复为全部列。
3. 查看按款和平铺，切换视图，确认表头与筛选结果。导出个人组时按原规则补工厂款号，全部列导出应有 26 列，单位和需求数值分列。点数量仍可查看凭证。

截图来自本机 Chrome 的隔离 Next 构建，使用合成订单和临时 PostgreSQL 16，页脚为提交前的基线。仅作工程核对。

## 检查

Node 24.24.0 下通过 `npm run typecheck`、`npm run lint`、`npm run build`、`npm run server:build`、采用 [Next 构建变量](../../../ops/junto-next/build.sh) 的前端构建及 `npm test` 1,169 项。应用内置 Node 加载本机原生依赖失败后，使用已安装的同版本独立 Node 构建通过。

[字段组测试](../../../server/integration/next-field-groups.integration.test.mjs)首次在物料行加载前读取表头。改为等待物料行出现后，断言删除最后一组时有 26 列，单项复测通过。[分页、缩放与 Excel](../../../server/integration/next-ledger-viewport-ui.integration.test.mjs)核对通过。

完整重跑以下 35 项专项，全部通过，无跳过。使用原有的隔离测试集群、全新浏览器配置和 Next 构建，覆盖个人字段、订单范围、跟进、明细、125% 缩放和下载回读。

```sh
node --import tsx --test --test-concurrency=1 server/integration/{next-field-groups,next-ledger-viewport-ui,material-field-groups,next-group-scope,next-tracking,next-personal-groups,next-follow-up}.integration.test.mjs
```

## 发布检查

[实现提交](https://github.com/clearisok/zhixu-erp/commit/d6e55fc2a565470fdbd856d181d7f6c86eba60d7)已核实远端一致。D351 以该提交的决策日志追加一条版本记录，原 928 条证据保持不变。

追加后，原[自测夹具](../../../tests/release-baseline-guard.test.mjs)的历史文档单批达到 67,351,925 字节，触发 64 MiB 限制。沿用 [#232 的两次有界读取](issue232-personal-groups.md)，改按清单的奇偶位置分配，去重后各为 51,500,951 和 54,159,410 字节。所有原始摘要、完整键集合和边界断言继续执行。未调整读取器、每批限制、正式检查或历史截图。

`npm run check:release-baseline -- --base-sha 4ecbfdbb3f5131225794f95832bf8d9ac76d48d9` 通过，覆盖 1 个界面文件。重新执行 `npm run test:release-baseline` 192 项和 `npm test` 1,169 项均通过，无跳过，两套有重叠。另通过 PR 基线解析 19 项和相关脚本的语法及 ESLint 检查。

## 同步主线后复测

[Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/351#issuecomment-8299897079)，来源为 2027-01-02 13:33（Asia/Shanghai）本次对话。

> 授权同步到 #352 分支并复测

在干净的 [#352](https://github.com/clearisok/zhixu-erp/pull/352) 分支 `feat/351-material-views` 上，从 `df501526936086f389f1407103273655a277d1a2` 同步含 [#347](https://github.com/clearisok/zhixu-erp/pull/347) 的 main `c92caff17308eacd328d8a5668bdfb2b5a6ab998`，生成 `08ea8ce9e5eb5f9c2adf35f275513eff3c351bd7`。合并索引条目，归档[双方的状态与接力](../completed/2027-01-02-352-sync-347/)。分别与两个父提交比对，物料实现及测试、上传时区改动均保持原样。更新界面影响记录与发布基线，保留 D351 原记录并按同步提交追加同内容的证据。

- 以新 main 完整 SHA 执行 `check:release-baseline` 通过，界面改动仍为 1 个文件。类型检查、lint、默认与 Next 前端构建、服务端构建均通过。
- 全量测试 1,169 项、发布自测 192 项、PR 基线解析 19 项及上列 Chrome 和临时数据库专项 35 项全部通过，各组有重叠。
- [上传离线检查](../../../server/integration/edge-upload-check.py) 38 项和[上传中继测试](../../../server/integration/edge-upload.test.ts) 5 项全部通过。仅使用合成数据，未执行真实上传、合入 main 或部署。
