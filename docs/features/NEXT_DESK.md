# WeaveOps 本地版 v1

2026-12-20。本机目录 `Weaveops-Next` 是独立 Git 工作树。运行「启动新版.command」，仅在 127.0.0.1:3196 提供 Server 身份入口。登录后从工作台、款式档案、报价、订单、物料追踪、出运批次、排单、关账进入。参阅[完整图文手册](../../public/manual/index.html)和[本地验证](../tasks/active/next-desk-20261220.md)。

## 数据关系

- 工作台从可信报价、订单 API 分页读取并按角色展示。款式档案按报价独立展示，使用订单当前商业版本中的报价 ID 与版本 ID 关联订单，不根据款号猜测归属。报价列表及基本信息在新版并列展示多方案数量，原计算、导出与冻结快照不改。
- 订单工作台按物理订单 ID 打开本单的手工物料和出运。自购与客供按需求行分别比较，厂供单列。未知不补零。手工台账独立于采购合同、来源仓储和成衣出货。需求行含规格、颜色、供应商、供料方式、单位，累计入库可修改，不能低于已登记的出运数量。可用量包括扣除预约出运。
- 出运批次以唯一发票号登记，逐行分配本批数量。已入库才允许分配。到厂按分配行整行确认，不能撤回，不反写订单数量、付款、生产或关账。分次到厂事先分批。部分到厂优先显示，余下明细仍检查逾期。计划时效、未到和实际到厂分别保存。日期按上海业务日。
- 对照 Junto 上 Cargo-GPS Next 2.3.0 的 index.html、next23.js 的 exportShips23、insights.py 的 phase 和 unit_totals。支持多视角、需跟进、批次预计与部分到厂，提供同表头十列导出与本地核对。核对只逐行比较文件内的汇总与本机发票；不做明细身份匹配或覆盖。历史未核实、自动采集、客供去重、实时双向同步、完整分色分码透视未接入。
- 分配数量、库存下限和差额使用 PostgreSQL numeric。新增接口仅当本机启动器传入 localCargo 时可用，沿用 session、权限、同源写入边界、订单暂停、业务身份和冻结检查。读取要求 order.view，物料另需 style_progress.read，编辑另需 style_progress.edit。历史需 style_progress.view_history，界面只加载最近 100 次内的相关变更。事务中检查版本、请求 ID 和原始提交。导出为本地下载。
- 新页面入口要求 Server、snapshot 与 WEAVEOPS_NEXT=1。复用原基础组件、登录、报价/订单写入、排产和关账服务，BoardUI [开源源码](https://github.com/BoardUI/boardui/tree/8190cb4318307e7c3ed193e2a6bc6c18fcc73517) 的 Counter、StatusDot、Kbd、cx 放在 features/next-desk/board，保留 MIT 授权并适配局部样式。

## 运行与保全

本机已准备相邻目录 Weaveops-Next-Local，包含独立的 Node、PostgreSQL 16、私有 Unix socket、数据库、附件和随机本机密码。首次在该目录的空白专用实例建立 weaveops_next，按主线 SQL 与 scripts/next-local/cargo.sql 初始化，仅首创生成示例。不得用生产库替代。初次初始化异常会停止，不能以删除目录修复。普通刷新、停止、重启不覆盖记录。脚本依赖这台 Mac 的现有运行目录及 node_modules，单独克隆源码不会携带运行时。重建静态客户端用 scripts/next-local/build.sh，普通默认 build 不启用新版。双击「停止新版.command」或在原启动窗口按 Control+C 停止。请保留两个目录和原仓库的 .git 工作树管理信息。

当前适用于本机小规模演练。汇总页加载可见记录全集，大库需后端汇总与压力测试。上线前仍需验证生产授权、来源适配、权限矩阵、回滚、备份恢复、真实模板和业务验收。
