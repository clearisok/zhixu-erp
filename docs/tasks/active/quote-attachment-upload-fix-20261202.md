# Issue183 报价附件上传修复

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
- 新浏览器回归加入原正式quote-server-ui默认套件，覆盖真实279KB .prj、空文件拒绝、部分批次、网络未知、201后GET失败、用户显式重读、字节/SHA及Browser隔离。专用本地环境变量仅独立运行该组；默认CI保留所有旧检查并增加该组。

下一步完成必要工程、实际隔离浏览器及截图、精确远端交付和PR评审；不合并或部署，不清真实缓存、对象、历史或备份。数据/权限/历史共享/业务规则未改变，无需新数据库或业务决定。
