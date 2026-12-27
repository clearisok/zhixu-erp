# Next · #257 剩余范围核对

2026-12-27 上海时间 · [原 PR](https://github.com/clearisok/zhixu-erp/pull/257) · Refs #254 · Refs #249 · [原 34 项记录](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/issue254-next-ideas.md) · [第一批](https://github.com/clearisok/zhixu-erp/blob/52c624310d929b01ed120235c3ab97852abb2b1f/docs/tasks/active/issue249-next-workspace.md)

用户要求在原分支剔除已发布重复内容，依据最新 main 解决冲突并更新原 PR，按飞书评语说明余项，暂不合并或部署。起点 feat/next-ideas-v1-review · 52c624310d929b01ed120235c3ab97852abb2b1f，工作树干净。对齐 main **c36fe5e616246002822944e1ead7a64f3a4b1e19**。保留双方历史，未改飞书。下表沿用 [v1 编号](issue254-next-ideas.md)，行号含导出表头，按描述匹配，排序后可能变化。

## 主线仍缺的七处代码

| 编号 | 行 | 飞书状态及评语摘要 | 相对 main 的功能 |
| --- | ---: | --- | --- |
| W02 | 3 | 忽略该项，原问题已解决 | 直接粘贴已有。仅合并同一图片正在进行的读取，保存期间保留原图并显示状态。 |
| W08 | 10 | 忽略该项，空 | 模板管理已有。窄屏文件选择框不再挤压，校验期间阻止重复提交。 |
| W13 | 27 | 忽略该项，空 | 速览补含加成估算及来源，区分加成前单件成本和分方案目标价。 |
| W14 | 28 | 完成，空 | 明细分方案显示确认成衣价、确认工价，保留缺值、零、原币和顺序。只填一项也可显示。 |
| W16 | 31 | 完成，空 | 已有横向对比。按库来源与规格对齐，缺来源时只认同一修订的行组，歧义分行。 |
| N1 | 16 | 未完成，空 | 每月关账价格确认助手。只读核对待核项、全部、币种、税率与冻结价格版本。 |
| N2 | 17 | 未完成，空 | 每月车间加工记录助手。按月份、车间及原生产组查看登记、更正及跨月待核项。 |

N1、N2 属于 New Idea。没有 Weaveops 行处于制作中或未完成。保留独有差异供评审，不重开已忽略的需求，不把空评语当成批准。核对价格不调价、不关账，车间记录不新增实绩或计算工资。

## 已排除的 27 项

- [W18–W28](https://github.com/clearisok/zhixu-erp/issues/254#issuecomment-8098061524) 共 11 项已由 #261 发布，飞书均完成、评语 ok。保持主线的标识、账号菜单、报价打开与编辑、附件预览、物料及台账。原 #249 的五项在这 11 项内，不重复计算。
- W01、W03–W07、W09–W12、W15、W17 共 12 项原有行为只作复核。W01 按现行加成口径核对。W03 沿用 #204 新台账，不恢复旧汇率操作。
- [N3 成本核算](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8096603067) 已由 #245 独立发布。Cargo-GPS C1 厂供需求及 C3 含余出库沿用主线。C2 与 W25 共用含余实物核对，正式入库差额仍按净入库，不扩大范围。以上四行表内仍显示未完成。
- Next 只读构建核对 [d5d7e099](https://github.com/clearisok/zhixu-erp/issues/258#issuecomment-8098480724)。主线此后 #264 为开发控制台。原稿与旧图按原始提交链接查阅，不替代本轮运行结果。

## 验证

- [W14 评审](https://github.com/clearisok/zhixu-erp/pull/257#discussion_r5058921812) 已复现。新增单独确认、0 和空位断言，按方案和价格渠道独立读取。工作台及导出延续原口径。
- 临时 PostgreSQL 与独立无头 Chrome。Next 构建、Server 构建、类型、lint 通过。专项 33 项和主线回归 66 项通过。横向对比使用主线价格台账，汇率调价测试只预览所选方案。实际生产数据、人工业务验收与发布不在本轮范围。
- 双亲整合点 [679bd83f](https://github.com/clearisok/zhixu-erp/commit/679bd83fd9e675295aee6ce07b749ce398251173)。保留父提交中的证据与原始图像散列，前向绑定决策日志、生产执行、关账年度读取和月度界面四份文档。
- 普通前端构建通过。npm test 1134 项、npm run test:release-baseline 192 项、报价列表与工作流、关账及生产执行接口回归 93 项通过。集合存在重叠，不累加。按上述 main 运行 npm run check:release-baseline，通过 17 个变更界面文件、13 个页面及 68 项能力的检查。仓库检查和生产验收分别记录。
