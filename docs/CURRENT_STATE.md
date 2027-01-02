# 报价中心 · 内部打印方案待评审

2027-01-02 · main **3f1560333baf1f02ce0082479e5cb1f2c28ef813** · [#367 方案 v1](tasks/active/issue367/README.md) · [三页打印样张](tasks/active/issue367/internal-print-sample.pdf) · [需求与决定](https://github.com/clearisok/zhixu-erp/issues/367)

仅提交方案。建议在报价明细分开提供客户导出和内部打印，在现有设置中维护附件类型与模板。排料文件格式、老款式图对客使用和首张图片自动选取规则待确认。没有改变现有功能、权限或数据，未授权实施、合并或部署。

# 织序 Next · 物料追踪连续浏览

2027-01-02 · main **7ec5e8858841a3d128e50e897fc6f62e6275d374** · [#358](tasks/active/issue358-material-scroll.md) · [同步与合入授权](https://github.com/clearisok/zhixu-erp/issues/358#issuecomment-8308373010) · [#360 文件接收进度](tasks/active/issue353-upload-progress.md) · [接力](AI_HANDOFF.md)

物料详情与出运建议改为向下连续浏览。物料详情去除三个底部横向定位入口。个人视图、「全部列」、横向滚动、完整合计和全筛选导出保留。滚动时每批最多 25 条物料，批次内容版本不一致时需要重读。跟进抽屉、出运批次和旧接口沿用原分页。

保留 #360 的文件接收、传输进度和回执核对。主线[原状态](tasks/completed/2027-01-02-358-after-360/main-CURRENT_STATE.md)和[连续浏览验证](tasks/completed/2027-01-02-358-after-360/pr361-CURRENT_STATE.md)分别归档。当前授权先合入 #361，再同步到 #364 复测，待 CI 全部通过后合入 #364。未授权部署或修改线上数据。
