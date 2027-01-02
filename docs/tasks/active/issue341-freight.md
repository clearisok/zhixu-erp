# #341 v4 · 到港和分批到厂

2027-01-02 · [方案 v4](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8308430356) · [本人批准与范围补充](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8308561228) · [v3 记录](issue341-arrival.md)

> 就按照 #341 的 v4 方案开始开发，同一条船有多张发票的，允许勾选后一起登记到港，到厂时可以分批确认。

原分支 `feat/module-341` 复核后从已合入的 `eb8014dbdc941d8bff92d73185c63fddbba59f4d` 快进至主线 `7ec5e8858841a3d128e50e897fc6f62e6275d374`，开始时无未提交变更。本次仅开发 Next 直采登记和相关物料读取。不上线，不改真实记录。无新看板。

## 物流与实收

- 同船依据为用户明确勾选的海运发票。一次到港写入同一个操作号。逐票重验已发运、权限、当前归属、成员、日期和登记版本。任一失效整次回滚。不按日期猜船，不合并发票。单票可跳过到港。
- 到厂按票明确选择本次收到的分配行、剩余范围内的数量和发生日。服务端锁内重算。出库、单位或归属有疑问的部分仅留物流记录。新单据不会把原待核数量升级为实收。有效实收按分配、日期拆分，出库、出运总数与额外仓数量不复制。实际登记和预计日补录始终分开。
- 已签收的整票、来源实际签收及登记过的行禁止重签。成员变化保留原事件并停止套用。已登记范围禁止再移出、归并或重建快递。未报关快递仍可先核实运单独立成批，再登记实收。只记未匹配物流前须明确提示后果。
- 0087 和最小权限需单独批准后才可发布。停写时保留表及兼容读取，不能简单退回只读旧整票的版本。无旧数据回填，不改变上游、原站和手工台账。

## 隔离验证

PostgreSQL 使用一次性库和合成单据。覆盖一次多票回滚、选择范围、权限、变更与过期、并发与超收、旧整票互锁、凭据补齐仍待核、独立快递、历史补录、物料缺口和排单到货份额。测试入口见 [跟单与出运](../../../server/integration/next-follow-up.integration.test.mjs) 和 [受限角色](../../../server/integration/material-field-groups.integration.test.mjs)。

## 同步主线后的核验

按[原 #341 开发分支同步范围](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567)，从 `36e43307e7679be8c15f890cfa7a7de19c2c67f6` 同步已核实的 #361 主线 `3f1560333baf1f02ce0082479e5cb1f2c28ef813`。整合提交 `cd69d62ea7ee3773ca456f8537ee9b68505a7f38` 完整保留 D358 和 D341-V4。物料连续浏览的读取版本包含到货事件，防止翻页中途跨已收版本拼接。

首次默认构建缺少 Next 参数。使用干净提交执行 `sh ops/junto-next/build.sh` 后复测，预约出运样例改从全部批次检查页面刷新和权限收回。未引用正式库。历史文档校验在更新证据、索引、状态和真实整合提交后通过。首轮 lint 扫到了忽略目录中的旧构建输出，复测仅排除该临时目录，未改变项目检查规则。

## 收货边界

仅已出库、仍有剩余数量的分配可选择。本次日期最早为所选明细的最晚出库日，有到港记录时也不得早于到港日。尚未出库的兄弟行不能勾选，也不推迟已发物料的收货。出库依据逐行核对，身份、归属或成员变化不能扩大收货范围。未报关快递在到厂弹窗可先转入原独立快递核验，未匹配记录会在保存前提示影响。

原预计补录截止日前的未归批票，即使尚无结论也按历史待确认查询。新登记有到港或部分到厂时按实际进度显示。完整、无差异且没有先前分批或到港的整票明确全选后复用旧签收，其余登记使用 0087。

## 验收入口与结果

2027-01-02 · [业务代码 326ce8c3](https://github.com/clearisok/zhixu-erp/commit/326ce8c3029194d766dd755b89a796e09e6a4e3b) · [相对主线](https://github.com/clearisok/zhixu-erp/compare/3f1560333baf1f02ce0082479e5cb1f2c28ef813...326ce8c3029194d766dd755b89a796e09e6a4e3b)。使用真实 Chromium、隔离 PostgreSQL 16 和合成单据。以下是 Next 页面操作记录，未接入正式库。

| 从哪里操作 | 应看到的结果 | 浏览器记录 |
|---|---|---|
| 在出运批次 `/transit` 勾选两票 | 同船按钮显示勾选数，未选发票不受影响 | [桌面总表](issue341-freight-images/select.png) |
| 同船登记到港 | 看清两票、合同、分配行和日期。两票同步到港，物料实收为零 | [手机确认](issue341-freight-images/port.png) |
| 进入其中一票的单合同，选明细并填写本次数量 | 打开时未默认全选，超过可收数量不能确认。一次收到 25 米，仅累计 25 米 | [桌面分批](issue341-freight-images/quantity.png) |
| 返回总表继续登记到厂 | 显示 25 / 60 米。再收 35 米后第一票共 60 米，第二票仍为已到港 | [手机进度](issue341-freight-images/partial.png) |

出运专项额外覆盖大票跨合同明细、取消、核对、归并、独立快递、历史、旧签收互锁、单据补齐、并发与范围变化。用户业务验收、合并、真实迁移和上线均未执行。

### 可复核的检查

- `npm run typecheck`、`npm run lint -- --ignore-pattern '.tmp-341/**'`、`sh ops/junto-next/build.sh` 均通过。构建使用干净的业务代码提交。
- `npm test` 通过 1,175 项。独立执行 `npm run test:release-baseline` 通过 192 项。各套件按自身结果列示，不累加。
- 在该 Next 构建上运行以下 PostgreSQL、浏览器和业务回归，共 150 项通过、0 跳过。桌面 1440 × 960 和触屏 390 × 844 均验证了同船两票到港、一票两次到厂与另一票状态保持。
- 发布基线使用 `npm run check:release-baseline -- --base-sha 3f1560333baf1f02ce0082479e5cb1f2c28ef813`。本次 8 个 UI 文件的影响范围见[变更记录](../../release/ui-changes/issue341-freight.json)。

```sh
WEAVEOPS_TEST_JUNTO=1 WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=2 \
  server/integration/{next-follow-up,direct-freight-ui,next-start-follow,next-tracking,gps-ui,next-ledger-viewport-ui,next-personal-groups,gps,material-field-groups}.integration.test.mjs \
  server/integration/{direct-freight,follow-page,follow-up,gps-model,next-tracking-index,start-follow,next-quantities}.test.mjs \
  server/integration/{migration-activation,ainuoke-storage-v2,fresh-start,production-board}.integration.test.ts
```

## 同步 #364 后复测

2027-01-02 · [PR #368](https://github.com/clearisok/zhixu-erp/pull/368) 于 `4221d1e87479c9c790b0d3ffb35b3b47092ed26a` 通过[发布基线](https://github.com/clearisok/zhixu-erp/actions/runs/53312389359)、[访问边界](https://github.com/clearisok/zhixu-erp/actions/runs/53312389342)及[服务端](https://github.com/clearisok/zhixu-erp/actions/runs/53312389369)三项检查。其间主线合入 [#364](https://github.com/clearisok/zhixu-erp/pull/364)。按[原同步范围](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567)将 `86c6cabd96f541181f629bca32f3e89117808948` 同步至原开发分支。真实整合提交为 `33b418761dc30a7a6dfd639ef67da9c05a6d6dc6`，保留 D341-V4、D362、两侧状态原文和既有证据。上述远端检查仅属于同步前提交。

主线引入的涤纶线规格用于换算需求。实收仍取本次核实的到厂份额。两处都用到的物料数量定义和浏览器测试已对照双方父提交检查。以上出运截图保持原版本。出运组件与登记服务没有因同步改动。

同步后在干净的整合提交上重新构建 Junto Next。类型、lint（仅跳过本地临时目录）、项目测试 1,175 项、发布基线回归 192 项分别通过。上面的专项命令追加 `server/integration/next-field-groups.integration.test.mjs`，共通过 153 项、0 跳过。桌面与手机均再次完成同船两票和分批到厂，[同步后手机进度](issue341-freight-images/partial-364.png)显示 25 / 60 米。独立快递、原核对、连续浏览、字段权限与规格冲突均有覆盖。

发布基线以 `npm run check:release-baseline -- --base-sha 86c6cabd96f541181f629bca32f3e89117808948` 复核，8 个 UI 文件通过。未改动线上业务数据、未执行正式迁移或上线。

## 同步 #365 后复测

2027-01-02 · 其后主线合入 [#365 付款资料核对](https://github.com/clearisok/zhixu-erp/pull/365)。按[原同步范围](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567)，原开发分支从 `80f0de0882aa3a17a8205bbf1f26741ee69784a3` 同步至包含 `949da6ee67368e2b51edbc1329ba3114cf0bcced` 的整合提交 `4343ab6ad7b76ba48b0942008a8977fe39e74827`。合并仅发生在开发分支。共享索引、状态、D359 与 D341-V4 以及双方历史证据均保留。对照同步前后的 Git 内容，#341 所有非文档文件完全一致。原截图仍对应各自提交。

同步前 `80f0de08` 的[访问边界](https://github.com/clearisok/zhixu-erp/actions/runs/53316201721)、[发布基线](https://github.com/clearisok/zhixu-erp/actions/runs/53316201710)和[服务端](https://github.com/clearisok/zhixu-erp/actions/runs/53316201707)均通过。同步后基于干净的 `4343ab6a` 重新构建 Junto Next。按上节相同范围复测，类型、lint、项目测试 1,175 项、基线回归 192 项、专项 153 项均通过。桌面与触屏均覆盖同船两票和第一票两次到厂。基线检查 `npm run check:release-baseline -- --base-sha 949da6ee67368e2b51edbc1329ba3114cf0bcced` 通过。正式库 0087 和上线仍待独立授权。

## 同步 #372 后复测

2027-01-03 · 按[原同步范围](https://github.com/clearisok/zhixu-erp/issues/341#issuecomment-8298706567)同步 [#372 演练管理](https://github.com/clearisok/zhixu-erp/pull/372) 主线 `d957991a4d8c2199ec66bde798d61ec537def6cf` 到开发分支。整合提交 `cc2ccd7a68130dcc2ed9ecbc1ebb321116f4e17f` 的另一父提交 `ee8c78387d275222d5a0df2561c1af087c9ff936` 已通过[发布基线](https://github.com/clearisok/zhixu-erp/actions/runs/53320151257)、[访问边界](https://github.com/clearisok/zhixu-erp/actions/runs/53320151287)和[服务端](https://github.com/clearisok/zhixu-erp/actions/runs/53320151271)。保留 D371 和 D341-V4 及此前全部证据。两分支仅五份共享文档重叠，出运界面、服务端、数据库和测试文件均与同步前完全相同。

重新构建 Junto Next，按 #364 同步后相同范围复测。类型、lint、项目测试 1,175 项、基线回归 192 项、专项 153 项均通过，桌面及移动端验证两票同船到港与按数量分次收货。发布基线检查 `npm run check:release-baseline -- --base-sha d957991a4d8c2199ec66bde798d61ec537def6cf` 通过。未运行正式演练、迁移或部署。
