# Junto阶段A：准入与最小部署适配

Refs [Issue189](https://github.com/clearisok/zhixu-erp/issues/189)。2026-12-03，Codex转录本会话用户决定：“现在立即开始阶段A，不要重新编写迁移方案，不要重复之前已经完成的调研。”仅批准服务器只读检查、本地适配及独立分支/PR。阶段B部署/恢复/合成业务写入与阶段C冻结/正式切换分别审批；不自动合并。

## Baseline

实际GitHub main与成功fetch均为 **190e452deae52f264474308458f83a41d5fe2d6e**。新独立worktree/分支`chore/junto-staging-adaptation`从该SHA/clean开始；旧worktree原状。原三摘要逐字归档于[此前状态](../completed/2026-12-03-before-junto-stage-a)。阶段A是Junto迁移适配，不是v2.1订单级隔离开发，不重做Issue174。

## 实测准入

北京时间15:28，`ssh junto`沿原Tailscale+现有密钥成功，jackson/hostname正确；i5-10400、6核12线程；内存7,154,143,232bytes、available6,391,328,768bytes，swap4GB未使用；根分区489,997,189,120bytes、available457,136,164,864bytes。NVMe型号KINGSTON SNV2S500G，控制器state=live；这不是SMART健康通过。

SSH/Tailscale服务active；Docker/Compose命令不存在，docker.service未安装，所以Docker Root Dir尚无；3003/18443无监听冲突。`sudo -n -l`要求交互认证；SMART/nvme工具未安装，未提权/安装或更改权限。SSH现有监听0.0.0.0/[::]:22，不等于已证明公网可达；本轮未新增公网监听，网络暴露核实留待受控权限检查。

## 最小代码范围

- trial.mjs/Compose新增明确tailscale profile，仅新Junto project、固定tailnet IP/端口/HTTPS origin、五服务、原PG16.15精确内容ID及固定app image ID可用；原local/staging默认不变，仍仅loopback。
- staging域名allowlist仅增加精确junto.weaveops.top，不允许任意host、路径或多个origin。模型层拒绝继承环境导致的绑定、镜像、origin漂移，原TLS/对象/卷/健康检查门禁保留。
- 构建期metadata沿用现有Dockerfile.server参数及明确SITE_ENV=staging；新增既有siteMetadata的Junto输入断言，不改业务/布局/依赖/migration。复用旧image会保留旧社交图域名，记录限制；如需修正，从同一业务SHA构建新产物并记录新image，不伪装原镜像。
- 不创建自动部署、恢复或迁移脚本；README只给下一阶段明确输入约束。

## 数据及运行保护

同日已完成的只读调查继续有效：643单、9报价，当前16原附件18,673,274bytes；16/16大小/hash及引用通过。最近已异机恢复配对仍只有15对象，已不足以覆盖后续写入。阶段B需要新鲜完整配对及角色/ACL恢复验证，不能拿旧数据验收。本文未重新扫描实库或生成备份。

原Staging190e应用保持；Worker停止、selected_source_invalid/5排队、unknown0及全部fault保留，cleanup=false。不接触Production、不触发来源HTTP、不冻结旧端、不在Junto创建容器。本阶段只有本地Docker Compose config解析，没有Junto Docker操作。

## 工程验收与交付

初关：Typecheck/Lint/production build已PASS；最初17项配置/Junto/metadata断言通过。随后运维全套37项首次36通过、1失败：原Windows私密目录生成pwsh进程20秒超时；并行构建/Typecheck/Lint结束后原命令原断言独立重跑37/37通过，失败/跳过0，17,821.7291ms。原失败日志保留，没有改timeout或断言。

root及发布回归仍在运行。精确main190e源码守卫首次因新增D202导致旧决策文档当前内容漂移而阻断；必须先提交真实文档checkpoint，再以前向supersedes证据绑定，保留旧ID/hash和截图，不改守卫或伪造历史。尚不宣称最终Gate通过。

测试与Hosted CI、目标机业务验收分别记，不互相冒充。测试失败保留，不修改超时/预期或跳过保护来变绿。

## 下一步最短路径

先评审此PR；人工安装Docker/Compose或提供明确受控sudo执行方式，并补一次SSD SMART摘要。随后请求阶段B一次性授权：所需目标依赖准备、Junto隔离五服务、源端受控短维护以取得最新完整配对后原样开放、受限传输/恢复与合成业务验收。不给DNS/Tunnel/Worker/正式切换授权。阶段B通过后再提交阶段C申请。
