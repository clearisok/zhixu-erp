## 报价工作台 · 本地核查与首批修改

2026-12-19，`feat/quote-workspace-requests` 从 main `ab855176ee8721ed7e3e049a69850866b9be9269` 开始。继续前核对[待决事项与验收记录](tasks/active/quote-workspace-20261219.md)。0068 只在临时测试库验证。不要覆盖尚未确认的价格、版本、导出和删除规则。未发布或部署。下文保留原运维工作记录。

# Junto阶段A：本地候选，等待评审与阶段B授权

2026-12-03；实际远端main基线 **190e452deae52f264474308458f83a41d5fe2d6e**。独立`chore/junto-staging-adaptation`，起点clean，其他worktree保留。[Issue189](https://github.com/clearisok/zhixu-erp/issues/189) / [短接力、授权、测试和准入](tasks/active/junto-stage-a-20261203.md)。[原main三摘要逐字归档](tasks/completed/2026-12-03-before-junto-stage-a)。

用户仅批准Junto阶段A只读准入、本地最小适配及独立PR，不合并、不部署、不创建Junto容器、不恢复/复制业务数据、不冻结旧端、不改DNS/Tunnel。阶段B/C分别审批；不是v2.1订单隔离开发。Worker停止、cleanup=false、旧库/备份/fault和Production边界不变。

SSH沿既有公钥/Tailscale已成功；12线程，available约6.39GB内存/457GB磁盘。Docker/Compose未安装，sudo -n需交互；SMART工具无，SSD健康未验证。不要向用户索要密码/私钥，不扩大sudo权限；后续需要人工安装或受控特权执行方式。

候选仅改trial/Compose的精确Junto HTTPS与tailnet绑定、原PG16.15内容ID校验及测试/文档；应用/依赖/SQL未改。构建metadata使用既有同SHA构建参数，复用旧image的社交图旧域名须记录。未来恢复必须取得最新完整配对；同日现有16附件不能用15对象旧恢复点替代。工程/远端交付结果见任务末尾；未完成项不得写成已通过。

阶段A工程：Typecheck/Lint/build、root1045/1045、发布191/191、运维37/37已通过；最终tailnet宿主机探测修正后运维再次全通过。root/发布验证7a78，最终源码守卫与远端/PR状态见GitHub及任务记录。用户准备最小受控sudo，未核实配置就绪；下一步仅评审与阶段B单独审批。
