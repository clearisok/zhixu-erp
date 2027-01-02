# 织序 Next · 合同上传时区、附件防重与国内领料补采

2027-01-02 · main **afecb4a7e952dbd6e615905f055862c541fbae02** · [PR #347](https://github.com/clearisok/zhixu-erp/pull/347) · [整合与合并授权](https://github.com/clearisok/zhixu-erp/issues/346#issuecomment-8298892758) · [#346 上传时区](features/NEXT_EDGE.md#346--上传服务的上海时区) · [#344 国内领料补采](tasks/active/issue309-domestic.md#同步合同附件防重主线) · [#340 合同附件防重](tasks/active/issue326-batch-review.md)

[内网个人上传服务](https://github.com/clearisok/zhixu-erp/issues/346#issuecomment-8298828060)已单独切换配置，只读挂载上海时区文件。原镜像、引擎、权限和上传记录保留。#347 整合不触发新部署。原批次需本人重新核对并确认，无自动重发。

主线已含 #340。面辅料合同按实际附件防重，仅唯一有效主单、附件明确为空且通过本人权限与确认检查时允许上传。发送前再查，保留原有回执核验，附件不明或已存在时拦截。报表标记仅展示，已有提交或回执未明时禁止重传。实际附件核对见 [#326](https://github.com/clearisok/zhixu-erp/issues/326)。

国内领料补采只在原出运全部读取和核验后进行。补采不可用时，可信原出运和本轮空证据一起发布，未证实明细继续待核。保留原始出库、成本、报价和月度核对。沿用原预算，补采默认关闭。[上次补采回退](https://github.com/clearisok/zhixu-erp/issues/309#issuecomment-8288015563)与本次开发复测分开记录。

保留 #339 侧栏保护、#313 跨日冲销校验和 [#257 报价与月度只读核对](tasks/active/issue257-main.md)。[#344](https://github.com/clearisok/zhixu-erp/pull/344) 已并入主线，补采发布和验收以 [#309](https://github.com/clearisok/zhixu-erp/issues/309) 单独记录为准。

整合前原文 · [#347 分支](tasks/completed/2027-01-02-347-sync/347-CURRENT_STATE.md) · [main](tasks/completed/2027-01-02-347-sync/main-CURRENT_STATE.md) · [内网规则](features/NEXT_EDGE.md)
