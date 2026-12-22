# Junto Next 独立站点

2026-12-22 北京时间 08:41 · [#201 本轮授权](https://github.com/clearisok/zhixu-erp/issues/201#issuecomment-7932445306) · [本机版](local-edition-20261222.md)。

Codex 转录用户决定，用户原话「部署到junto 域名next.weaveops.top」。在前一版本上独立部署 Junto Next v1，保留原站、Mac 和 Cargo-GPS，继续禁止恢复自动同步、合并和代签。取数只读，维护操作仅限全新的目标。两站各有业务写入和用户权限状态。原站后续变动包括改密与停权均不会自动传播，管理人员须分别维护。

## 构建与上线边界

新工作树 chore/junto-next 从本次 fetch 核实的 main ab855176ee8721ed7e3e049a69850866b9be9269 创建，快进到前序已核实的 b5b7df7351a538ecf37fc401d5fa79fb643a0dd7，开始干净。原始报价工作树未跟踪文档继续独立。此前的 Mac 运行目录和交付提交不修改。

1. 仅在 Junto 取原站一致性归档，排除会话。同机保留账号、原密码校验值和原角色，口令与业务文件不离开主机。附件与数据库引用逐项核摘要。原站与 Cargo-GPS 分别使用自己的只读事务，GPS 限同源、同合同核对范围。复制时点不替代核验时点。
2. 首次部署使用新建目录和 PG16 空集群，数据页校验开启。PG 无网络，通过 Unix socket 和 peer 身份映射连接。比较全部历史表、序列、附件与约束后，仅以专用容器在新副本执行 [一次性初始化](../../../ops/junto-next/initialize.mjs)，核对集群 ID 和待应用清单。禁止在重启或已有数据库上执行初始化。
3. 从干净工作树执行 [构建脚本](../../../ops/junto-next/build.sh)。[Compose](../../../ops/junto-next/compose.yml) 使用已核实的主机镜像作为 Node 与原生依赖环境。新版本构建独立只读挂载在 /next，依赖通过该目录下 node_modules 指向容器 /app/node_modules。应用为非特权进程，仅写自己的附件和数据库。未启用采集或来源写回。
4. 绑定 127.0.0.1:18782，仅供同机隧道回源。外部访问固定 https://next.weaveops.top，根路径转工作台。严格检查域名、HTTPS 转发协议和写入来源。会话名称与校验均隔离。历史 Mac 版接入和浏览器模式保持原样。
5. V1 环境标识修正。原代码在所有 Next 构建固定显示 LOCAL、本机版、本机排单与仅本机登记。仅 Junto 版对应显示 NEXT、Junto 副本、本站排单与仅本站登记。保持布局、交互、权限和来源时间口径。校验见[站点约束](../../../server/local-edition/junto.test.ts)、[会话隔离](../../../server/integration/local-session.integration.test.mjs)与双宽度 Chrome 演练。

## 恢复边界

首次公开前对新站独立备份并验证。需要暂停时只停止专用应用，保留库、附件、原站和源快照。以后如有业务写入，须先做新的配对备份，切勿用初始化时的副本覆盖。恢复只在独立空目录进行。域名、站点运行、GitHub 交付、业务签收和自动同步分别核实。
