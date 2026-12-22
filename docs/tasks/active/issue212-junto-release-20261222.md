# Junto Next · 订单流程与管理页直达上线

2026-12-22 北京时间 · [需求 #212](https://github.com/clearisok/zhixu-erp/issues/212) · [开发对照](issue212-next-navigation-20261222.md) · [用户授权](https://github.com/clearisok/zhixu-erp/issues/212#issuecomment-7956018926) · [合并 #213](https://github.com/clearisok/zhixu-erp/pull/213)

Codex 转录本次会话的用户决定。

> 继续，合并 PR #213 并部署到 Junto Next，保留所有现有数据，不影响原站

## 发布范围

- 核实 PR head 为 `ce7b6be60d40794b89d7f59772f38bb15a27afbb`，base 为 `6dd3deb22b49dcd79d9c2014afe52411f10ba27b`。[三组检查](https://github.com/clearisok/zhixu-erp/pull/213/checks)均通过后，用原 head 校验合并。fetch 后 main `ed3537f2bb9d7d8384eb9672634cf8ebf2e0132c` 与 PR head 的文件树相同。交付记录分支 `chore/junto-next-release-213` 从该 main 独立创建，初始工作树和暂存区干净。原工作树未跟踪文档继续保留。
- 从干净合并版本运行 [Junto 构建](../../../ops/junto-next/build.sh)。Next、GPS 联测 64/64，含导航、原生缩放和只读审计，另测 Junto 与迁移证据 9/9。构建标识 weaveops-next-junto-v5，gitCommit ed3537f2。
- 新版本目录逐个核验 731 个文件，发布包 SHA-256 `1ef1e7896ebca7f3490c65f8cfae0d90c6a98235743c86a6027d15b9e6c9e16d`。其中 441 个非客户端文件与 [上次版本](phase13-junto-next-release-20261222.md) 一致。数据库、后端服务、配置、依赖及迁移未变。未执行初始化、采集或同步状态变更。

## 配对备份与恢复

23:08:33 在 Next 的 PostgreSQL 16 独立实例导出可重复读的只读快照。数据库归档使用同一快照，配对保留角色、配置、3 个状态文件及 50 个原件。逐项核对附件引用、长度和 SHA-256，共 33,869,558 字节。受限备份只保留在 Junto Next 根目录的 `backups/pr213-20261222-ed3537f2`，清单 SHA-256 为 `f7b5ed72cb5ee54d6a92b33b038af84b9b61b5449bd83c5248e3b977d9022cd9`。私有检查记录在 `checks/pr213-20261222-ed3537f2`。

在独立、禁网、全新空目录演练恢复。先校验备份清单，再恢复角色与数据库，复制附件与状态。按表比较 159 张表的行数和内容摘要，比较 8 个序列及调用状态、角色、状态文件和附件，差异均为 0。演练账号仅在隔离库创建。切换前后两次由新应用在该隔离环境登录，读取 13 页 643 份订单、23 份报价，逐件下载核验全部附件，核对合同往返、采购归属、291 份 GPS 合同、224 个出运分组、排单、同步审计只读、退出和 5 项权限拒绝。演练应用与数据库已正常退出。不得将演练库用作恢复源。

## 在线结果与回退

- 23:11:02 开始对比切换前在线库。确认无差异、无活动查询、最近 90 秒无会话活动及无执行中采集后，23:12:23 至 23:12:29 只切换 [Next app](../../../ops/junto-next/compose.yml) 版本并核验。禁用依赖重建、镜像拉取及构建。六秒为操作与核验区间，未测用户中断时长。
- [公网版本](https://next.weaveops.top/build-info.json) 与源站均为 ed3537f2。10 个页面、网页帮助、46 份 JS/CSS 摘要、7 个匿名接口的 401、异源拒绝和健康检查通过。公网帮助页仅有 Cloudflare Insights 脚本及换行差异。独立 Chrome 在 1440 和 390 视口复核首页未登录落点、登录页、手册新入口和报价中心访问控制。
- 23:12:39 至 23:13:20 再次比对在线库，159 张表、8 个序列、角色、附件和状态文件与新备份一致。原站五个容器、Cargo-GPS 与 Next 数据库的 ID、启动时间和健康状态均未变。原站版本仍为 190e452d，构建信息摘要一致。仅 Next app 重建。历史 5 项排队记录保留，运行中 0 项。
- 保留旧应用 `bcf9ae2bf93a687bf4f8dfd49ea255994eb2c076`、原配置和历次备份。启动或源站检查失败时只退回原应用，本次未触发。后续有写入需重新做配对备份，禁止用旧数据覆盖在用库。未调整原站、DNS、隧道和 Mac 版。
- 未代用户登录现用站点或写入真实业务数据，实体手机、岗位业务签收及异机容灾未验证。后续[物料试用筛选和同步 #214](https://github.com/clearisok/zhixu-erp/issues/214)单独处理，以上为此次应用切换时点。
