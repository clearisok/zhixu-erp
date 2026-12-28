# Next 内网采集迁移 · #284 v1

2026-12-28 · [方案](https://github.com/clearisok/zhixu-erp/issues/284#issuecomment-8144870473) · [用户决定](https://github.com/clearisok/zhixu-erp/issues/284#issuecomment-8145205985) · [技术记录](features/NEXT_EDGE.md) · [上阶段](tasks/completed/2026-12-28-284-g2/AI_HANDOFF.md) · [主线接力](tasks/completed/2026-12-28-before-284-v3/AI_HANDOFF.md)

在绑定树 feat/module-284 执行控制台 module verify 后恢复。开工基线 4871ecec678c479374ebb7461e16a636ed0c9265，已合入主线 1ef60e2b6fca468e78c80ac172d0c89aac73b4b4。公共采集和成本只读的租约、加密交接与受限传输已过分项离线检查，未实测 ERP、部署或验收。已验证个人只读映射、换人、撤权与模拟上游。已验证异常与暂停提示。已将 D284 文档的 Git 证据追加到发布清单。已在禁外联容器验证前版状态恢复，补充断网过期与进程重启保护。已验证临时链路、受限签发测试和首份备份清单。隔离恢复、应用及模拟来源检查通过。已加发布与消费时间、断链保护及日志轮换。[PR #288](https://github.com/clearisok/zhixu-erp/pull/288) 已交付初版。双端断线、重启与合成消费通过。发现并修复本地只读请求半关闭后响应为空的问题，未触碰生产。复核最新提交、CI、双端联调、实机审核和窗口准入。切换时按[用户补充决定](https://github.com/clearisok/zhixu-erp/issues/284#issuecomment-8145696359)先排空、再暂停站内上传和草稿，保留全部历史，禁止回退旧公网。
