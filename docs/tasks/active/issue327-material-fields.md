# Next 物料字段排序和分色用量 · Refs #327

[现有功能改进 v1](https://github.com/clearisok/zhixu-erp/issues/327) · 2026-12-31 17:25（Asia/Shanghai）。Codex 转录用户决定，来源为本次对话的文字改动指令及字段配置截图。原图未上传。

> 增加右边字段能够拖转排序的功能，另外，增加对应大身颜色的字段和对应色订单数以及单耗的字段，单耗需要含损耗

原图「已选字段」每行有勾选框、字段名和上下箭头。本次按指令在该行左端添加拖动手柄，保留原操作。新增三列只在「全部 26 列」及选用它们的个人字段组展示。已有组不自动添加。开发、隔离验证及提交评审，未授权真实采集、合并、部署或修改业务数据。

基线为校验过的 main `a483099138238d9b3edc5bcabf2ececc1e8e5776`。本轮独立工作树从干净的分离 HEAD 创建 `feat/327-material-field-order`，初始 HEAD 等于该基线。#239 的编辑器、#254 的列定义和 #292 的导出继续共用字段键。

## 本机验收

1. 在隔离 Next 的 `/materials` 进入物料设置 → 字段配置。选择个人组，添加「大身颜色」「对应色订单数」「单耗（含损耗）」。拖住右栏行首手柄，移到另一行上半部或下半部，松手后核对位置。支持边缘滚动，按箭头也可逐行调整。搜索右栏时排序停用。
2. 取消再打开应保留旧顺序。保存后刷新，按款、平铺和 Excel 应遵循新顺序。平铺和导出按原规则补工厂款号。不同账号定义隔离，过期稿被拒绝。品名可移动，不能删除。
3. 合成物料「711 藏青」适用于墨黑和松绿。分别核对 40 件和 60 件，0.5 米/件加 5% 损耗后均为 0.525 米/件。页面和 Excel 各保留一条明细，核对原有的合计、查看凭证和出运建议。

[桌面配置](issue327-images/field-editor.png) · [分色对照](issue327-images/field-view.png) · [触屏配置](issue327-images/field-editor-mobile.png)。均为本次开发树在本机 Chrome 截取的合成订单，构建标识为提交前的基线。非线上版本或用户验收。

## 数据与回退

- [只读报表](../../../tools/ainuoke-bridge/ainuoke_bridge/next_logistics.py) 6087051 补取 StyleColorcy、Num、Lost。[原申购报表](../../../tools/ainuoke-bridge/ainuoke_bridge/next_ledger.py) 6086257、6086259 补取 Num、Lost。沿用原报表、合同范围、双读和频次，无新增请求。原快照兼容，缺项显示待核。
- [追踪索引](../../../server/cargo/tracking-index.ts) 核对重复流水和唯一匹配的申购明细，不跨来源拼接净耗与损耗。申购单位采用已核实的换算。按采购确认、用量未确认或同色不同单耗时不猜算。单耗只作每件含损用量参考，不参与确认、补料、入库、报价或生产计算。
- [成衣分色](../../../server/cargo/material-colors.ts) 在原订单和进度权限内，按有效订单读取正式分色件数。识别完整颜色、唯一色号或唯一名称，同色去重。未核实颜色保留来源说明，件数待核。[导出](../../../server/cargo/tracking-export.ts) 单色数值保留数字类型，多色按相同顺序分行。三个字段均不参与合计。
- 无迁移、权限或运行配置变动。依赖采集端更新后取得完整字段，实际返回覆盖率待核。回退时保留新版个人组版本和旧快照，避免旧客户端编辑含新键的组。未改订单组或旧字段键。

## 隔离检查

macOS、Node 24.24、Chrome、临时 PostgreSQL 16.15。通过类型检查、ESLint、服务端构建、默认及 Next 前端构建。按 ops/junto-next/build.sh 的导出变量构建 Next，未执行发布。以下专项通过 19 项和 29 项。

```sh
WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=1 server/integration/{next-field-groups,next-group-scope,material-field-groups,next-ledger-viewport-ui,next-tracking,next-personal-groups}.integration.test.mjs server/integration/next-tracking-index.test.mjs
(cd tools/ainuoke-bridge && python3 -m unittest discover -s tests -p 'test_next*.py')
```

初次遇到临时库共享内存不足，等资源可用后串行复跑。拖动测试在抽屉动画结束后定位，覆盖鼠标双向拖动、触控取消、滚动至末尾、搜索限制、刷新与下载回读。未操作其他进程或真实库。

## 工程结果

实现提交 `9ac4ae5702136b7dd55e84c44267c927d062f1d5` 已核实远端一致。随后只补接力、验收记录及发布清单的 D327 前向版本。原决策与截图证据均保留。

- `npm run typecheck`、`npm run lint`、`npm run build`、Next 环境下的前端构建及 `npm run server:build` 通过。
- `npm test` 通过 1,168 项，`npm run test:release-baseline` 通过 192 项，均无跳过。套件有重合。
- `npm run check:release-baseline -- --base-sha a483099138238d9b3edc5bcabf2ececc1e8e5776` 通过，覆盖 4 处界面文件。[界面变更记录](../../release/ui-changes/issue327-material-fields.json)。
