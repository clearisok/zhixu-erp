# WeaveOps Next 优化 v1 第一批 · Refs #249

2026-12-26 上海时间 · [需求](https://github.com/clearisok/zhixu-erp/issues/249) · [用户决定转录](https://github.com/clearisok/zhixu-erp/issues/249#issuecomment-8083346320)

**Codex 转录用户决定**　用户在本次会话批准「批准方案v1，先做第一批，完成后给我看一下实际效果，暂不部署。」按紧邻的方案回复，第一批为 W19–W22、W28。报告附件中个别批次标签与回复不一致，W23–W25 留在第二批。本批沿用原有公式、仓库口径、权限、数据来源和字段组。不含导航改版、筛选合计、导入、部署、合并或关闭需求。

分支 `feat/next-workspace-v1-a` 起于核实的干净 main `090dcc294763939730a026ea44bfb4a47fb133ec`。开发期间 [#244](https://github.com/clearisok/zhixu-erp/pull/244) 合入。首次提交前核对本批所有文件，保存精确副本并预演重放，任务分支快进至 `88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2`，保留关联物料及到厂四列明细。以该完整 SHA 为此次发布检查基线。

## 界面与验收

以下图片均来自本机 Chrome、全新浏览器配置与一次性 PostgreSQL 合成数据。原实现对照来自 090dcc29 的源码副本。其余图片均为 88c4dec6 上叠加本次变更后的本地构建，右下角 LOCAL 标识对应构建时的基线。未使用飞书原图、真实账号数据或线上站点。

### W20 保存时保持原位

在 `/quote-center/detail?id=SK-222` 分别选中第二条面料和第二条辅料，修改工价说明，滚回面料。测试用独立事务暂持样例行锁，让真实 PUT 等待，再解除锁并核对版本。

[原实现处理中](evidence/issue249-next-v1-a/w20-before-saving.png) · [本批保存前](evidence/issue249-next-v1-a/w20-draft.png) · [本批处理中](evidence/issue249-next-v1-a/w20-saving.png) · [已最新](evidence/issue249-next-v1-a/w20-saved.png)

原实现临时禁用时隐藏两侧列表，展开原本隐藏的明细，辅料顶部从 490 移至 668 CSS 像素。本批在保存中保留列表、粘贴区和可见明细，暂时锁住修改。三次量取两个分区顶部、选中键、列表行数和可见明细数，结果相同。重复点击只提交一次。另一个写入先完成后，旧草稿收到 HTTP 409 并保持待核对。无成本编辑权的查看者可看所有获准行。

### W19 报价行直达

[列表与箭头](evidence/issue249-next-v1-a/W19-board.png) · [打开的记录](evidence/issue249-next-v1-a/W19-detail.png) · [手机返回](evidence/issue249-next-v1-a/W19-mobile.png)

在 `/quote-center?view=board` 点击 FX-670 正文，右侧显示该款。用键盘或触屏打开 DR-992 行尾箭头，详情进入 DR-992。返回时定位刚打开的款。检验跨页搜索、页内筛选、滚动位置、已归档范围与受限用户入口。返回标识限本标签页、当前会话，最多十个。刷新丢失临时上下文后使用普通列表。

### W21 工价与汇率

[桌面](evidence/issue249-next-v1-a/w21-labor.png) · [390 像素](evidence/issue249-next-v1-a/w21-labor-mobile.png)

原始工价、只读 USD/CNY、折合人民币和说明依序排列。经销示例为 2.30 USD、6.70 和 ¥17.41，沿用固定折算系数。修改仍走本方案设置。CNY 和加工报价不增加换算字段。

### W22 图片预览

[适屏](evidence/issue249-next-v1-a/W22-fit.png) · [放大平移](evidence/issue249-next-v1-a/W22-detail.png) · [手机适屏](evidence/issue249-next-v1-a/W22-mobile-fit.png) · [双指放大](evidence/issue249-next-v1-a/W22-mobile.png)

在 DR-992 款式图和附件预览中查看两张尺寸不同的图。检查原尺寸、适屏、加减、鼠标及键盘平移、双指缩放、切图复位、关闭后焦点与位置。手机模拟中图片宽度加倍时页面缩放仍为 1。下载文件与上传原件逐字节一致。

### W28 物料与出运表

[按款](evidence/issue249-next-v1-a/w28-materials-grouped.png) · [平铺 21 列](evidence/issue249-next-v1-a/w28-materials-flat.png) · [出运](evidence/issue249-next-v1-a/w28-transit.png) · [物料卡片](evidence/issue249-next-v1-a/w28-materials-mobile.png) · [出运卡片](evidence/issue249-next-v1-a/w28-transit-mobile.png)

`/materials` 与 `/transit` 使用四款、每款十二色的隔离样例。宽屏保留工具栏、表头和分页，数据区独立滚动。复核第 26 行、滚动至最右和末行、明细返回的双轴位置与翻页复位。

Chrome 原生 125% 缩放，1366×768 的[物料](evidence/issue249-next-v1-a/w28-materials-125-1366.png)和[出运](evidence/issue249-next-v1-a/w28-transit-125-1366.png)可到末行。1440×900 时[物料展开侧栏](evidence/issue249-next-v1-a/w28-materials-125-1440.png)沿用既有容器规则切到卡片，[收起侧栏](evidence/issue249-next-v1-a/w28-materials-125-1440-collapsed.png)恢复宽表。[出运](evidence/issue249-next-v1-a/w28-transit-125-1440.png)保留主线新增关联物料。

## 工程验证与回退

macOS、Chrome 159.0.8154.113、Node 24.24.0、PostgreSQL 16.15。Next 构建使用本地标识，按 ops/junto-next/build.sh 的业务开关设置 Server、可写报价、session 与 snapshot。仅对测试夹具写入。指定 WEAVEOPS_TEST_PG_BIN、WEAVEOPS_TEST_PG_CLIENT_BIN 和 CHROME_PATH。可用 WEAVEOPS_DRILL_EVIDENCE=1 让仓库浏览器工具在隔离目录记录原图。

```sh
node --import tsx --test --test-concurrency=1 server/integration/{next-quote-row-ui,next-quote-edit-ui,next-quote-preview-ui,next-ledger-viewport-ui,next-quote-workspace-ui,next-quote-filing,next-material-trial-ui,next-personal-groups,next-field-groups,material-field-groups,next-tracking,direct-freight-ui}.integration.test.mjs
node --import tsx --test --test-concurrency=1 server/integration/{next-ledger-viewport-ui.integration.test,direct-freight.test}.mjs
npm run check:release-baseline -- --base-sha 88c4dec6efb6e1f364c8f106a5f4f80c87c01bf2
```

在 88c4dec6 基线上，npm run typecheck、npm run lint、npm run build、Next 前端构建和 npm run server:build 通过。npm test 1,112/1,112，npm run test:release-baseline 192/192，第一条专项命令 21/21，第二条含加强的表头定位断言与货运投影 13/13。各套件范围重叠。发布检查覆盖 14 条 UI 路径。首次守卫自测执行期间主线前进，旧进程按原锚点比较新摘要，出现 5 个 STATE_BASELINE_DRIFT，固定新基线从头运行后全部通过。未修改旧证据哈希。

本批仅改变 Next 前端行为。回退可切回本批前的应用版本，保留数据与历史，不涉及数据迁移或还原。手机使用 Chrome 触屏模拟，未做实体手机、Windows 或线上真实业务验收。用户尚未批准部署。
