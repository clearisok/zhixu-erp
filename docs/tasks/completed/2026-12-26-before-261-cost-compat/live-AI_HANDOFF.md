# 织序 Next · 成本核算 V1.1 接力

2026-12-26 · main **4a250688645052f2eef119acda226c53dcc667db** · [成本核算](features/COST_TOOL.md) · [特殊款号授权](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8090354579) · [#245](https://github.com/clearisok/zhixu-erp/pull/245) · [出运合并](tasks/active/issue252-shipment-merge.md) · [同步隔离](features/AINUOKE_SYNC_RELIABILITY.md)

[成本核算 V1.1](https://github.com/clearisok/zhixu-erp/issues/217#issuecomment-8084769273) 已在 Next 上线，沿用系统管理员限制。主线已包含 #255 出运合并和 #256 同步隔离。18:01 上海时间核对 Next，应用 `25b22155`、成本读取 `89b75ad1`、独立采集 `a59d11da`，已应用迁移 0076。保留现有账号、库、配置、历史、出运及采集服务。

从干净的 `feat/217-cost-next-page`、`89b75ad1` 整合主线。六处文档与清单冲突保留两边记录，整合前双方状态已归档。合并点非文档文件与当前线上应用一致。 网页服务和独立读取服务已同步调整输入校验，保留字面反斜杠与精确归属检查。出库缺单位列入面辅料待核，核实金额保留，相关单耗不计。用真实目录和只读来源验收，CI 通过后按 [#217](https://github.com/clearisok/zhixu-erp/issues/217) 的授权发布。核实发布锁和原版本，备份并隔离还原，仅切换应用与成本读取。发布结果与已知限制见需求记录。无需变更迁移、授权或合并 #245。

[整合前主线](tasks/completed/2026-12-26-cost-before-255/main-AI_HANDOFF.md) · [整合前评审](tasks/completed/2026-12-26-cost-before-255/review-AI_HANDOFF.md)
