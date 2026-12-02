# PR184 合并及 Staging 发布门禁核查（2026-12-02）

Refs [Issue183](https://github.com/clearisok/zhixu-erp/issues/183)。用户聊天明确：“同意推进 PR #184 的合并与 Staging 部署。”包括最新CI、main兼容性、合并184、标准发布及回滚、应用/Worker/心跳/附件服务核查、隔离报价279KB PRJ上传/刷新/下载字节/明确拒绝后编辑保存/无重复丢失。D2074只读，异常先说明安全恢复。用户要求门禁失败不得绕过，不擅改真实业务数据/Worker/调度，不部署Production。[授权转录](https://github.com/clearisok/zhixu-erp/issues/183#issuecomment-7346234251)。

## 合并与既有回归

- 起点fix/quote-attachment-upload-reconcile / **2df5f3ef598ea2bb8d0aa83c4a5b3f5ffb240eb0** / clean；f120及pr178-stage未修改。
- 最新main396b03c443f2170255ea4927e05d5889bdcb4b96；184 base=main、HEAD2df、mergeable clean，reviews/comments为空，无auto-merge。仓库允许merge、ruleset为空；App无branch-protection读取权限，未提升权限/绕过保护。
- 精确2df三项SUCCESS：[source](https://github.com/clearisok/zhixu-erp/actions/runs/46824482370/job/143266143800)、[baseline](https://github.com/clearisok/zhixu-erp/actions/runs/46824482368/job/143266044956)、[team-access](https://github.com/clearisok/zhixu-erp/actions/runs/46824482380/job/143266044884)。按expected_head_sha普通merge仅[184](https://github.com/clearisok/zhixu-erp/pull/184)。实际main **118b7fa99763ca9af4ae0817bda2c094a3176f09**，父亲396b与2df。Production仅workflow_dispatch，未触发。
- 候选完整UI80/73通过/7失败，未改main396b对照78/71通过/7失败，逐名相同三个叶失败及父测试，新增两宽附件通过。已查重并独立登记[185币种准备](https://github.com/clearisok/zhixu-erp/issues/185)、[186默认列](https://github.com/clearisok/zhixu-erp/issues/186)、[187容器宽度](https://github.com/clearisok/zhixu-erp/issues/187)，原Project自动Idea。保留场景依赖/根因未明限制，不扩修复/删测试/降断言。
- 其它开放PR重叠主要共享摘要/manifest；PR169及Staging保留版还重叠quote-editor.tsx，不能回退原文案。现网459005ad含未合并PR176/172/173与存储v2，**禁止直接main覆盖**。
- 本记录独立分支chore/pr184-staging-release，从实际main118b/clean建立，仅文档及manifest锚点收口；未提前集成/构建/发布。原工程结果见[原任务](quote-attachment-upload-fix-20261202.md)，不冒充本轮重新跑过。

## 发布前实际只读结果

使用仓库既有Staging主机、原SSH key及严格host-key核验；旧weaveops别名本机缺失，另一个junto目标认证拒绝后未重复或更换凭据，之后按仓库明确的原Staging地址连接成功。GitHub旧进程代理7888不监听导致首次fetch失败，一次只读进程级proxy空值对照成功fetch实际main；共享网络/认证均未改。

2026-12-02 **21:05:07 北京时间**执行原Supervisor `--config <existing-config> recovery-check`：原锁、原DB-only健康检查，sourceRequests=0/businessWrites=0，不是activate/tick/backup，不改旧status。

| 项目 | 实测 |
| --- | --- |
| Staging | https://staging.weaveops.top |
| source | **459005ad4a7a1be2297fbf2b9fddfaea3443de34** |
| build | staging-order-workbench-459005ad，旧构建 |
| app/gateway/objects-tls image | sha256:bca822b41d3eefe7143ccc65cdecf09de3124d2c86d3ce657168e20d575881a3 |
| operator image | sha256:44943440c1338041fee9064f5326cab220021bb78781a3733f23a8db2053b019 |
| app/gateway/objects-tls/objects/database | 全部running/healthy |
| 配对pins / 原executor check | 全匹配 / EXACT_TARGET_VERIFIED |
| Supervisor / Worker | RECOVERY_BLOCKED / stopped，监管enabled=true |
| 源控制 | enabled=true，paused_reason=**selected_source_invalid** |
| 最后heartbeat | **2026-11-30T03:18:54.819Z**，北京时间11:18:54.819 |
| 最新原备份 | 20261130T193003Z-36a433cc，BACKUP_VERIFIED，finished2026-11-30T19:31:11.743877Z，cleanup/原服务恢复true |
| cron SHA256 | c71caad3ddc46bf13a725ddd15e53b82345208ead6deb044e13dca3559716f82，原值未改 |
| 本次真实业务写入 | **0**，仅正常认证记账 |

原Gate **allowed=false / admin_paused_or_unknown**，collectionError=null：

| 原check | 值 |
| --- | --- |
| admin_not_paused | **false** |
| backup_process_exited / backup_children_exited | true / true |
| docker_exec_quiescent / backup_lock_released | true / true |
| database_healthy / migrations_current | true / true |
| no_unknown_result / worker_exclusivity_verified | true / true |

**发布前STOP**。这不是备份损坏/DB故障结论；旧verified备份也不能替代本次新鲜备份/隔离恢复。未维护、备份、trial配置/compose升级或回滚；不清pause、启动Worker、改调度/清理/保留/网络/DB。selected_source_invalid详细根因未定位，不推定人工管理员停用或本PR回归；暂停在本次任何发布动作前已存在。用户明确要求门禁失败即停。

## D2074及验收边界

正常既有管理员API GET：quoteId **1372c803-e80d-47d0-abef-9c692e71aac2**、version **4**、Revision **4ff4e3e8-d484-429f-91ab-924f64b0a918** readOnly=false、2图片/0文件。未取得用户原失败HTTP响应，计数不证明未知上传绝无对象；没有报价/附件/控制写入。

新独立浏览器深链接跳至登录页，临时标签随后关闭；未刷新/关闭用户原标签或清草稿/存储。**API可编辑不等于原标签内核对状态恢复**。安全方案：先保留全部未保存输入，核对Server版本/附件及可取得的原上传命令，再由用户明确处理未保存修改后显式重新读取；禁止清缓存、自动重传、删对象或DB“解锁”。本轮没有执行恢复。

[D2074原页](https://staging.weaveops.top/quote-center/detail?id=1372c803-e80d-47d0-abef-9c692e71aac2)仅为旧版本核查入口，**不是新版PRJ验收页**。尚未创建隔离测试报价，也未执行Staging279KB上传/刷新/下载/明确拒绝后保存/无重复验收。用户原PRJ未提供，本地279*1024合成.prj通过不能代替原CAD内容或Staging验收。附件容器healthy不等于端到端上传通过，没有本轮部署后截图。

## 安全续执行

1. 独立只读定位selected_source_invalid的原采集证据/选定来源契约，明确暂停原因和受影响范围；无证据前不重采/清pause。若需范围外Worker/来源修复或恢复控制，按用户STOP边界先报告具体方案。
2. 恢复条件明确后走原受审管理员恢复及原9Gate，不SQL清pause。重新核实当前main/Staging，制作同时包含实际main118b及当前Staging459005ad的独立集成候选，保全其它已验收改造/完整历史/冻结证据；本轮仅预案。
3. 原Supervisor锁/优雅停稳、新鲜paired backup/isolated restore、trial/projectUpdateConfig仅release identity、发布后paired backup/restore、原9Gate及真实新heartbeat。保留旧镜像/config/备份与全部业务卷，回退不得旧库覆盖期间新增数据。
4. 然后才建明确标记隔离报价，实际验收279KB文件、字节、拒绝后保存及去重，提供真实SHA/URL/截图；D2074只读，Issue183人工验收前不Done/关闭。

[实际合并记录](https://github.com/clearisok/zhixu-erp/issues/183#issuecomment-7346297684) · [发布前STOP](https://github.com/clearisok/zhixu-erp/issues/183#issuecomment-7346388822) · [旧共享摘要逐字保全](../completed/2026-12-02-before-pr184-staging-release/CURRENT_STATE.md)。本阶段无产品源码/业务/schema/UI行为变化，原冻结证据/截图ID/能力状态不改，不新增业务决定或UI影响记录。

## 本阶段检查与checkpoint边界

实际main118b源码/证据守卫PASS：13页、68能力、0个UI输入变更、errors=[]。15条相对文档链接及三个共享摘要的main锚点检查PASS；归档与原main Git blob字节精确一致（最初工作树Copy保留CRLF，核实仅换行差异后归档改为原Git字节），manifest深比较仅baselineSha改变。diff --check PASS，产品源码/权限/数据库脚本未改。

额外Windows重跑test:release-baseline未得到完成结论：约15分钟持续运行无报告后，在本次发布已因原门禁STOP的情况下，确认该任务测试子进程和父进程身份后主动停止；未修改测试/断言，原输出保留于ignored outputs/pr184-release/release-tests-windows.log。不能称本阶段182/182新跑通过，也不能把主动终止当产品回归。PR184精确2df三项Hosted CI SUCCESS和原7aaa本地182/182属于各自已完成证据。本阶段为纯文档检查，没有重复Typecheck/Lint/Build或写真实业务数据。此分支是可恢复checkpoint，发布Gate未完成，不创建额外产品PR或宣布交付完成。
