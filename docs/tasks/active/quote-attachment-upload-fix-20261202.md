# Issue183 报价附件上传修复

当前：PR184待评审；专项修复/必要本地门禁通过，额外完整报价套件与main有相同3个叶失败，详见Gate3。不合并或部署。

2026-12-02，用户聊天原话：“上传附件后出现错误，测试并解决”；补充：“prj格式 279KB 一个文件”。这是Codex转录用户决定，授权对此缺陷复现、修复与测试，不扩展为新的合并、真实上传或部署批准。原截图为D2074，运行459005ad，提示已确认0个/可能已提交和Server写入需核对。

## Baseline与边界

从本轮fetch核实的origin/main **396b03c443f2170255ea4927e05d5889bdcb4b96** 创建独立分支fix/quote-attachment-upload-reconcile，起点同SHA且clean。原feat/order-workbench与codex/pr178-staging-integration及其他PR分支不改。Issue183纳入既有Project，自动Idea后按明确修复授权进入In Progress，Start Date 2026-12-02，其他用户配置保留。

只读Staging核对D2074当前version4、默认Revision可编辑、2图片/0文件。没有上传或改真实报价/附件/业务数据。正常管理员登录只沿用现有会话/RBAC；SSH别名weaveops本轮不可解析，未改配置或绕道取得日志。没有实际用户上传请求的服务端响应证据，因此线上此次HTTP415属与精确场景一致的根因推断；隔离真实API可确定复现415。

## 复现与修复

客户端直接把File.type作为Content-Type。浏览器/系统没有.prj的MIME映射时该值为空。原routes/service拒绝空MIME，返回415 unsupported_attachment_type，尚未创建附件元数据或写对象。原controller把所有错误包装成可能已提交，原persistence及editor也无条件锁定编辑，掩盖明确拒绝。

先加失败回归再修复：真实Node API+临时PostgreSQL+MemoryAttachmentStorage，空MIME文档复现415；客户端明确415测试也复现截图原“已确认0个、可能已提交”。不改服务器校验，文件页签空MIME使用服务器已支持的application/octet-stream，原字节/name/kind/token/版本不变；图片MIME和签名验证保持。按279×1024字节合成.prj补真实上传、版本+1、metadata类型与下载字节相等测试，未假装真实业务原文件。

只对upload阶段服务器明确返回的精确status+code校验拒绝解除该次写锁，并展示文件类型/空文件/大小/文件名等实际原因。白名单限定validateUpload/readBinaryBody在任何写入前返回的错误；auth/409/5xx/未知码、非JSON、网络中断继续fail-closed。已有成功批次前缀保留mirror和版本，不清理/重传。201已确认后列表读取失败单独提示已上传、列表未完成，继续阻断盲重试。aggregate及其他专用命令错误保护不变，未自动重读/刷新/回退IndexedDB。

## 验证状态

- 原客户端拒绝测试：预期失败，准确复现旧误导文案。
- 原API空MIME测试：预期失败，真实415；修复后API6项均通过，279KB .prj下载字节一致。该批其余客户端/持久化29通过1失败为新测试错误沿用了含既有附件的fixture；改为明确的空报价fixture，不改变断言或产品逻辑。
- 修正fixture后客户端+持久化24/24通过，包括0/1已提交后拒绝仍能明确保存、草稿/mirror/CAS保留；所有未知/鉴权/409/错误阶段继续阻断。
- Typecheck通过。完整Lint、正式Build、根测试、release182/精确基线守卫及实际Chromium1440/390回归仍进行中；不预写成功。
- 新浏览器回归加入原正式quote-server-ui默认套件，覆盖真实279KB .prj、空文件拒绝、部分批次、网络未知、201后GET失败、用户显式重读、字节/SHA及Browser隔离。专用本地环境变量仅独立运行该组；完整套件默认保留旧检查并增加该组；Hosted工作流接线在Gate3补充，不能将两者混称。

下一步完成必要工程、实际隔离浏览器及截图、精确远端交付和PR评审；不合并或部署，不清真实缓存、对象、历史或备份。数据/权限/历史共享/业务规则未改变，无需新数据库或业务决定。

## Gate2 最终本地工程与浏览器结果（2026-12-02）

Gate1产品checkpoint **7aaa99530287db46b141c6fa648439c4d7528d10**，官方git-delivery一次push，EXACT_HEAD_VERIFIED/DELIVERED_VERIFIED、NETWORK NORMAL。后续仅测试driver/记录/截图调整，四份产品文件、server/attachments及其它生产代码没有变化；运行构建仍明确绑定7aaa，不伪装为后续文档HEAD。

| 检查 | 精确结果 |
| --- | --- |
| Typecheck、完整Lint、server:build | 7aaa通过；Windows完整Lint及受影响文件Lint也通过，最终driver r2单文件Lint通过 |
| 正式前端Build | Windows Server authority、build attachment-fix-7aaa-windows，7aaa完整生产Build成功 |
| 客户端/写锁/API | 最终完整30/30，包括合成279KB空MIME .prj真实API上传、下载全部字节相等；0/1前缀后明确拒绝的草稿/镜像/CAS、未知/权限/并发/历史保护均保留 |
| 根测试 | 7aaa默认Browser测试环境，完整1033/1033，176303.756115ms；仅限制执行并发2，不过滤测试 |
| 实际main源码守卫 | 7aaa相对396b03c443f2170255ea4927e05d5889bdcb4b96，精确4个UI/交互路径PASS，13页/68能力历史不变 |
| 发布门禁 | 182/182，160785.931559ms |
| 实际Chromium | 正式构建+真实API/临时PG/memory storage，1440和390两宽及父测试3/3，35238.8632ms；实际上传、字节/SHA、明确拒绝后保存、部分前缀、网络未知、201后GET失败不重传、原显式重读和Browser隔离通过 |
| 清理 | 浏览器profile、测试PG及Memory storage按原owned fixture清理PASS；真实环境0业务测试写入 |

首次UI测试已真实走完成功上传、空文件拒绝和部分批次，停在一条错误的新增假设：原保存按钮并未原生disabled，而是在点击时按既有Server错误保护拒绝写入。没有为测试修改按钮；改为实际点击并核对无PUT、版本不变、草稿仍在的业务断言；显式重读等待原错误真正消失，防止将旧文档误当新读取。最终两宽完整通过，未删除任何旧CI检查或降低业务断言。新组默认加入原正式quote-server-ui套件末尾；专用环境变量仅用于本地最小充分运行。

环境失败也完整保留：旧Linux测试镜像缺rolldown等原生依赖，首次Build失败；在任务专用镜像按原lock执行npm ci补齐，镜像解包及两次并行容器出现Docker EOF/502，不能记构建或测试通过。未重启/更改共享Docker配置、服务器或网络。最终前端改用既有Windows锁定依赖正常Build，实际Chrome也在Windows完成。Linux工程初轮误带Server构建变量跑Browser根套件，1031通过/2失败为明确的authority环境冲突；恢复该套件原默认环境后完整1033通过，Docker运行限制2CPU/2GiB与测试并发2只约束任务容器，不改项目断言/业务资源规则。原失败日志留在ignored outputs/attachment-upload，非提交证据不上传。

最终截图见[隔离实际页面及限制](../../release/evidence/attachment-upload-20261202/README.md)，旧阶段摘要[逐字归档](../completed/2026-12-02-attachment-upload-gate1/CURRENT_STATE.md)。必要产品feature与4路径V1影响已同步，不新增业务/架构决定或改冻结能力标签。最终结果提交还需再验精确HEAD守卫，按原官方一次交付核实远端后创建到main的PR，链接和远端实际结果回填[Issue183](https://github.com/clearisok/zhixu-erp/issues/183)，不能以本地工程PASS代替远端交付或部署。

当前Staging仍既有459005ad；本修复未合并、未部署，无真实附件清理/重传/改名、数据库变更或新Worker操作。等待代码与用户评审，不关闭Issue。

## Gate3 完整报价UI与main对照、自动回归接线

PR **https://github.com/clearisok/zhixu-erp/pull/184** 已创建，目标main。39995a40a288b19cff11f2ee4b825375934ba4cd再次精确4路径守卫PASS，官方一次push且远端精确核实；Issue183仅进入Review并保持开放。后续本阶段只改CI接线及结果文档，产品仍为7aaa。

额外实际运行原正式报价UI完整套件：候选80项/73通过/7失败（291976.682ms）。失败包括**三个叶场景与其父测试**，不能将其报告为整套通过：币种更改准备请求被拒、默认列实际多出confirmedGarment、1280表格1104px大于1021px容器；新增两宽附件场景在同一完整运行中仍通过。

为区分本PR回归，另从精确actual main **396b03c443f2170255ea4927e05d5889bdcb4b96** 用git archive导出完全未修改的源码，沿用同一锁定Windows依赖/Server构建开关/Chrome环境，独立构建attachment-baseline-396b并使用全新测试PG/profile完整跑原套件。结果78项/71通过/7失败（272507.1714ms），**逐名称比对完全相同三个叶失败**。候选仅增加两个附件宽度并通过，未新增失败；各阶段有依赖，不能据此声称三个独立产品Bug或详细根因已定位。没有修改币种/列宽/价格业务规则，没有删掉旧断言。main与候选失败原日志及owned清理结果均保留于ignored outputs。

检查真实workflow后发现，原team-access/source工作流并未调用完整quote-server-ui；此前“默认CI增加该组”的说法需区分套件和Hosted接线。本阶段在first-team-access.yml现有Server Build/Chrome之后新增独立附件回归step，显式ZHIXU_ATTACHMENT_UPLOAD_ACCEPTANCE='1'运行同一正式报价套件的目标组，约35秒；完整suite仍保留原全部测试并默认包含新组。使用js-yaml比较修改前后，去掉新增step后全部原workflow语义完全一致；不改权限、job预算、其它测试、部署或自动合并。新step对应的实际命令/流程此前已真实通过3/3，未把完整套件的既有失败藏成通过。

最终提交继续做精确HEAD守卫并按官方一次push核实远端，更新原PR184及Issue183，不创建重复PR。Hosted CI按最终HEAD实际状态记录，旧39995上的baseline成功不冒充新提交全绿。新CI尚未跑完则明确运行中。旧Gate2共享摘要可由[不可变39995文档](https://github.com/clearisok/zhixu-erp/blob/39995a40a288b19cff11f2ee4b825375934ba4cd/docs/CURRENT_STATE.md)恢复；所有历史结果、日期、限制与冻结证据保留。
