2026-12-21 · [艾诺科 ERP 数据请求指南](AINUOKE_DATA_REQUESTS.md) · 分支 `chore/ainuoke-read-guide`，origin/main `ab855176ee8721ed7e3e049a69850866b9be9269`。原报价分支起点 `884f055f29203e6e59dd09dfc9bf333dcaeee36b`，保留指南副本。初版 11 张、12 种查询，离线客户端 89 项和基线 191 项通过。初版 Safari 无权限、Chrome 未连接的限制已由本轮 Chrome 现场只读核查补充。现场另查 34 张，用户确认弃用 6087038，仅保留历史记录。第 8–12 节剩余 33 张，32 张有行，6086917 空集。后续优先核对库存、核销及生产凭证。未改 ERP、未启用同步、未部署。本轮 ID 排重、27 个本地链接、发布基线与 191 项测试通过。仅本地提交，缺少 PowerShell 运行时，未推送、未建 PR。

# Junto阶段A：本地候选，等待评审与阶段B授权

2026-12-03；实际远端main基线 **190e452deae52f264474308458f83a41d5fe2d6e**。独立`chore/junto-staging-adaptation`，起点clean，其他worktree保留。[Issue189](https://github.com/clearisok/zhixu-erp/issues/189) / [短接力、授权、测试和准入](tasks/active/junto-stage-a-20261203.md)。[原main三摘要逐字归档](tasks/completed/2026-12-03-before-junto-stage-a)。

用户仅批准Junto阶段A只读准入、本地最小适配及独立PR，不合并、不部署、不创建Junto容器、不恢复/复制业务数据、不冻结旧端、不改DNS/Tunnel。阶段B/C分别审批；不是v2.1订单隔离开发。Worker停止、cleanup=false、旧库/备份/fault和Production边界不变。

SSH沿既有公钥/Tailscale已成功；12线程，available约6.39GB内存/457GB磁盘。Docker/Compose未安装，sudo -n需交互；SMART工具无，SSD健康未验证。不要向用户索要密码/私钥，不扩大sudo权限；后续需要人工安装或受控特权执行方式。

候选仅改trial/Compose的精确Junto HTTPS与tailnet绑定、原PG16.15内容ID校验及测试/文档；应用/依赖/SQL未改。构建metadata使用既有同SHA构建参数，复用旧image的社交图旧域名须记录。未来恢复必须取得最新完整配对；同日现有16附件不能用15对象旧恢复点替代。工程/远端交付结果见任务末尾；未完成项不得写成已通过。

阶段A工程：Typecheck/Lint/build、root1045/1045、发布191/191、运维37/37已通过；最终tailnet宿主机探测修正后运维再次全通过。root/发布验证7a78，最终源码守卫与远端/PR状态见GitHub及任务记录。用户准备最小受控sudo，未核实配置就绪；下一步仅评审与阶段B单独审批。
