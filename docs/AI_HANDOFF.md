# 织序 Next · #289 开票记录与内网付款申请

2026-12-29 · main **94ca53624d3292407037a9c67f379b9cc71d796a** · [方案](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8170576200) · [用户批准](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8170590779) · [原 #283 接力](tasks/completed/2026-12-29-before-289/AI_HANDOFF.md)。

沿用绑定的 `feat/module-289`，恢复前执行控制台 `module verify --issue 289` 并检查 HEAD 与差异。本机开发及隔离测试，禁止真实登录、建单、合并及部署。保留 #284 个人只读默认、原通用写入关闭与旧公网禁用。

第一阶段从干净的主线起步。0081 追加确认快照及各次尝试和回执，历史不可覆盖。临时 PostgreSQL 升级、原存储与上限权限共 11 项通过，增补最小授权与历史保护后复验通过。前端、专用内网申请与个人桥接并行开发中，先保留独立数据库提交，待同任务工作区干净后统一核实送达。
