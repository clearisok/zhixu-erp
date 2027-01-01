# Next · #292 物料详情导出

2026-12-29 · main **ffc3399497d23825999254ba9b8921f5cc84a736** · [本次范围与验证](tasks/active/issue292-material-page-excel.md) · [交付记录](https://github.com/clearisok/zhixu-erp/issues/292) · [原 #289 接力](tasks/completed/2026-12-29-before-292/AI_HANDOFF.md)

任务分支 `feat/292-material-page-excel`，[PR #293](https://github.com/clearisok/zhixu-erp/pull/293)。v2 从任意页导出全部匹配明细。用「筛选合计」比对行数，再对照所选列及跨页顺序。浏览器验证使用隔离样例。前后端须配套，评审、岗位验收和上线分别确认。下方为主线原记录，相关授权仅适用于原任务。

# 织序 Next · 历史签收与开票记录接力

2026-12-29 · main **2ca43a5840f8636c68792fd8113002c811a6c4bc** · [#283 历史签收](tasks/active/issue283-outbound.md) · [#289 开票记录](tasks/active/issue289-plan-records.md) · [联合发布授权](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8171857179)

在已绑定的 `feat/module-283` 先运行控制台 `module verify --issue 283` 并核实状态。历史签收实现 `0ec89c6e`、[送审提交](https://github.com/clearisok/zhixu-erp/pull/290) `dd1a4717`。开票记录的数据提交 `ed31a1c6`、功能提交 `5d212e06` 和评审提交 `0130938a` 已随 [#291](https://github.com/clearisok/zhixu-erp/pull/291) 合入。本次仅整合 6 份共享文档和发布清单。

[用户决定](https://github.com/clearisok/zhixu-erp/issues/283#issuecomment-8171841254)要求更新分支后重新验证，待新 CI 三项通过再合并。上方联合发布授权取代其中单独发布的范围。核对最终提交内容，先完成备份、断网恢复、0081 及回退演练，再发布 Next。历史签收仅核验，不补写。核实原始日期及全表校验值。保留 #284 限制和专用开关关闭状态，禁止真实建单、重放或释放不明占用。用户验收独立。

[出运评审原文](https://github.com/clearisok/zhixu-erp/blob/dd1a471760838cc2cb7732afe66582e433217c6f/docs/AI_HANDOFF.md) · [开票评审原文](https://github.com/clearisok/zhixu-erp/blob/2ca43a5840f8636c68792fd8113002c811a6c4bc/docs/AI_HANDOFF.md)
