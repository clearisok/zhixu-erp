# Quote Center 附件模块

## 2026-12-19 本地候选

已保存报价的款式图区域接入原附件上传流程。空图点击后粘贴，已有图时使用粘贴新款式图入口。一次处理一张图片，换图保留原图，先上传再按需设为款式图。上传已完成而设置结果不确定时提示核对。无关字段编辑不重载附件清单，已收到的写入快照优先于旧请求。


## 2026-12-02 空MIME文件兼容与明确拒绝恢复

Issue183：浏览器对.prj等普通文件可能不给出File.type，Server文件上传客户端使用既有application/octet-stream表示未知文件类型，文件字节不变，图片MIME/签名和100MiB服务器约束保持。upload请求仅在原验证器/读体明确返回已知status+code、证明尚未写入时允许修正文件后人工再操作；已确认批次前缀、镜像、版本及其它草稿保留。201后列表读取失败单独说明已上传并阻止盲重试；auth/409/5xx/未知结果继续原核对保护，不自动刷新、重传或回退IndexedDB。历史共享rename等规则不变。[任务/精确验证](../tasks/active/quote-attachment-upload-fix-20261202.md)。

## Purpose

2026-10-08 Server 版本工作流增量：新 Revision 经原 repository transaction 继承 metadata 关系、顺序及 style 标记，可信服务逐条关联审计；不复制 binary。历史共享 rename 继续禁用，新版本 unlink 不改变旧历史关系或删除存储对象。页面版本命令/aggregate/附件共用写锁与最新 expectedVersion；修复 portal 确认表单向外冒泡触发 aggregate save。实际 Chromium14/14 包含两类型继承、当前解绑后继续保存、旧历史不变和原下载 bytes/SHA；disposable command 测试包含关系/关联审计失败全回滚。不是实际 COS/生产部署验收。

附件模块为单张 Quote Revision 提供图片和文件管理。图片可预览并指定款式图；普通文件只允许下载。默认 Browser 与旧真实 runtime 仍 IndexedDB；D-097 显式 Server 构建的正式 QuoteEditor 已注入同一 Q4B Server controller/panel，实际 Chromium 使用 memory storage/新 PG 验证上传、mirror/version、后续 dirty aggregate save 与实际页面下载 Blob 字节/SHA-256，未真实部署/激活，不接根路径旧 ERP API。

Server 详情缩略图/款式图/预览/下载由 controller metadata/blob loader，不回退 IndexedDB；页面 persistence 统一写锁、baseline 与版本推进，generic PUT 不可改关系。保留历史共享 rename 禁止、503 storage 未配置与不确定命令 fail-closed，不扫描 COS/删对象/新增GC。rename/link/unlink/style 的实际 API/controller 回归与当前页面上传验收须区分，不能声称每一按钮均人工生产验收。

D-099 用户列表验收反馈授权接通只读款式图：有界 summary 仅在选择 styleImage 时返回默认 Revision mirror 与同 Quote/Revision 正式 style/image relation 一致、available 且 PNG/JPEG/WEBP 的 `{ attachmentId, mimeType, byteSize, sha256 }`，否则null；不选择则省略。不返回 storage key/URL/文件名/binary/历史聚合。仍使用现有 quote.view/session 受保护 scoped download，并复核实际对象。列表48px contain，max3并发/30s timeout，MIME/size/hash校验；持续可见性观察与引用计数在最后可见消费者退出时取消下载、清空img并释放URL。列表技术阈值为每图2MiB/1,048,576像素/4096边长，总预留8MiB/4,194,304像素；未知尺寸先预留单图最大像素，已取消但未完成的下载不提前释放预算。超过阈值提示在详情查看，不修改100MiB上传契约；动画、16bit PNG和不支持的头部在解码前拒绝。max25页内关系不是主要内存限制。预算不等于浏览器RSS硬上限或即时GC保证。不新增缩略图对象/公开 COS 接口/写端点/schema。[独立资源生命周期与大图证据](../tasks/active/d099-list-acceptance.md#pr-89-p2--image-memory-follow-up-2026-10-10)；真实 COS/数据库/运行环境未操作。

### Protected list thumbnail (2026-10-10)

The preceding original-download P2 limits are historical, superseded **only for list loading** by an authorized read-only rendition. `GET /api/v1/quotes/:quoteId/revisions/:revisionId/attachments/:attachmentId/thumbnail` accepts no query parameters and reuses the original metadata/read relationship, available lifecycle and trusted session/quote.view checks on every request. No Server cache; no role/catalog change. Response is JPEG binary with Content-Length, X-Thumbnail-SHA256, no-store and nosniff; no source key/URL/filename/signature/decoder error. Browser validates bounded length, MIME, SHA and256px dimensions before Blob URL creation. Original `/download` and upload100MiB contract unchanged.

Server reads at most32MiB original, validates HEAD then full body size/SHA before isolated decoding. Two admitted jobs globally,25 bounded queue entries (10s admission),30s total request/10s child deadline. Child receives no credentials/network client, uses sharp0.35.5/libvips with cache off/concurrency1, max24million pixels/12,000px edge/single frame, auto-orient, contain256px/no enlargement, white transparency background and JPEG quality75, max96KiB. Each disposable decoder has128MiB V8 heap and256MiB sampled RSS guard (child plus independent Linux parent25ms monitor); cancellation kills it and destroys storage streams, including pending HEAD. These are bounded input/decode budgets, **not** instantaneous kernel RSS or browser GC guarantees. No retained native decoder process/cache after completion; no extra COS object, PUT/DELETE, schema or cleanup job. Browser retains max25 verified small renditions (2.34MiB encoded/6.25MiB logical RGBA pixels), max3 reads and35s timeout; last visible lease releases immediately. Unsupported/corrupt/animated/extreme inputs return a safe unavailable placeholder without original fallback. [Actual tests, Linux compatibility and Preview delivery](../tasks/active/d099-list-acceptance.md#protected-server-thumbnail-follow-up-2026-10-10).

## Q4C-B REAL COS closure + persistent credentials (2026-10-08)

**Real COS preflight PASS，来源为用户提供的官方 Node 执行输出与 checksum；本轮未远程获取原文件或重算 hash，未重跑 COS。** Reviewed source `a979d4b4dd65edcb29473d6e7bfc036942b94b4b`，宁波 Ubuntu 工具目录 `/home/jackson/zhixu-q4cb-tool.BaG86d29`。工具源码来自该提交且未重写；工具副本的 package/lock 根依赖清单调整过，**不是原仓库完整 npm ci 验收**。

- `zhixu-object-storage-preflight.v1` / PASS / exitCode 0 / 65536 bytes；HeadBucket、PUT、HEAD、GET、DELETE、postDeleteAbsent、cleanupConfirmed、metadataSha256Match、downloadSha256Match 全 true。
- UTC `2026-10-08T09:26:15.212Z` → `2026-10-08T09:26:17.163Z`；probe `zhixu-preflight/53643f60-b760-40ab-80ba-537c55d8cab0/probe` 已确认清理；probe SHA-256 `4ce972f8b9d978a4a8177753b90f1431bfa93fdc41014e82847712005b3be27d`。
- 原证据 `/home/jackson/zhixu-evidence/cos-preflight-20261008T092614Z-2001623.json`；用户提供文件 SHA-256 `327d3e40f49e4edc925b390c516e9be84cccd4da771f84dd2052b24938ae59d8`。仅文字追溯，不重建/伪造原 JSON。
- s3 / `https://cos.ap-hongkong.myqcloud.com` / ap-hongkong / weaveops-prod-1501437430 / forcePathStyle false。Private bucket 无 anonymous/CDN/static website 是 USER CONFIRMED；probe 不证明 `attachments/*` Delete 已 explicit deny，也不证明 runtimeConfigReviewed。**PASS != production attachments active**。

### Persistent credential engineering (not installed on real host)

`storage-config.ts` 继续纯解析；`storage-config-loader.ts` 是 Server/runtime/preflight/offline check 共用同步 IO 边界。保留 env-only；新增 `ZHIXU_ATTACHMENT_S3_ACCESS_KEY_ID_FILE` 与 `_SECRET_ACCESS_KEY_FILE`，必须 absolute path。每个 credential 的原文 env 与对应 FILE 只可选一项，声明空 env 也不能绕过冲突。Regular file only、拒绝 symlink/missing/unreadable/empty/oversized/非法内容；上限 4096 ASCII non-whitespace bytes，可带一个 LF 或 CRLF。只将内容传给 parser/SDK，不回写 process.env、不输出秘密、片段或密钥 hash。

可选 `ZHIXU_ATTACHMENT_CONFIG_FILE=/etc/zhixu/cos.env` 只加载 allowlisted 非敏感 `KEY=value` 配置及两个 FILE 路径，绝不 shell source/eval；不接受明文密钥或未知字段。明确 env 非敏感配置覆盖文件值，但 env credential + FILE 冲突始终拒绝。显式 storage=disabled 不打开 config/secret 文件，缺省 disabled 不读 secrets。Server config 在 pool、同步和 listen 前验证，失败仅 code/field，不输出 raw error stack。HTTP/Browser 不能指定 secret path。

`npm run check:object-storage-config -- --config <absolute cos.env>` 完全 offline、无需 DB/auth/S3Client。只输出安全 identity 与来源 env/file，`networkContacted=false`、`databaseContacted=false`、`runtimeDeployed=false`；不证明凭据有效或 IAM 完整。现有 preflight evidence contract 不变。

`npm run build:object-storage-tools` 生成 `dist/cos-tools/`：仅 setup script、三个 compiled offline modules 和 type=module package manifest，无 node_modules、业务数据或密钥。可将这个经过测试的目录独立传到未来 Ubuntu；Node >=22.13 即可运行，不需整套前端依赖。以下命令从该工具目录执行，**仅提供将来人工步骤，本轮不执行真实安装**：

```sh
sudo node scripts/setup-object-storage-credentials.mjs --directory /etc/zhixu --uid "$(id -u)" --gid "$(id -g)" --endpoint https://cos.ap-hongkong.myqcloud.com --region ap-hongkong --bucket weaveops-prod-1501437430 --force-path-style false
node dist/server/server/attachments/check-config-cli.js --config /etc/zhixu/cos.env
```

UID/GID 在上述 host CLI 场景取当前管理员的实际 numeric identity，**不代表未来 service identity**。Setup 从 `/dev/tty` raw hidden prompt 读取两项，不接受命令行/历史/日志/env 密钥；默认拒绝覆盖，所有 target/ancestor symlink 拒绝。目录必须由指定 uid 持有且 0700，文件指定 uid/gid + 0600；两份 secret exclusive 发布后最后发布 cos.env，中途失败补偿本 attempt 的文件、保护 racing/existing target，不误报成功。既有目录权限不符合则拒绝，绝不自动放宽。轮换需明确选择新版本目录（同一 `--directory` 流程），offline 验证后另行授权切换配置，不做 in-place overwrite/自动轮换。

Host：`/etc/zhixu/cos.env` 仅非敏感配置；`/etc/zhixu/secrets/cos/secret-id`、`secret-key` 为明文受限文件。容器只读挂载至 `/run/secrets/zhixu_cos_secret_id` / `zhixu_cos_secret_key`，FILE 指向 container path，不能用 host path。`ops/examples/cos-secrets.compose.yml` 是不自动启用片段，默认 Compose/Dockerfile 未接线。file-source secrets 的 YAML uid/gid/mode **不保证宿主 bind 文件权限**；未来须核对真实服务 numeric UID/GID（不能假设 root/jackson）、实际可读性与 ro mount。Disposable Linux 已验证 owner 1001 可读/错误 1002 被拒绝、0600、ro 阻止写入；这不是实际主机证明。

受限明文文件不是保险箱：root/Docker 管理员仍可读取，须保护主机、备份与管理权限。无 Vault/KMS/自动轮换平台；不得放 actions-runner/_work、Git、镜像、build args/build-info。`.dockerignore` 排除 env/secrets；不要自行把 tool 输出或真实安装目录放构建 context。

**Real host secret installation NOT EXECUTED；production runtime storage NOT ACTIVATED；真实 0008 NOT EXECUTED；Quote/attachment authority BROWSER；Q3 master/settings SERVER；Q5 Execute NOT AUTHORIZED。** Runtime 公网 timeout 硬化、CAM 正式附件删除拒绝、runtime config/IAM/身份/挂载核验仍是独立 activation prerequisites，本轮不扩张实现。下文早期 Q4C-B “NOT RUN”是合并前工程历史状态，不覆盖上述真实 PASS。

## Current Browser behavior (unchanged)

- 报价详情使用一个“附件”Card，固定放在当前报价明细的最后：面料成本 → 辅料成本 → 工价 → 其他费用 → 附件；即使没有附件也保留空状态和上传入口。
- 历史 Revision 的附件 Card 保持相同位置，只允许图片预览、图片下载和文件下载。
- 图片支持 JPG/JPEG、PNG、WEBP，多选上传、限定 Paste Area 的批量剪贴板粘贴与批量拖放、缩略图、上一张/下一张预览、持久化重命名、下载、删除和设为款式图。
- “粘贴图片”Modal 打开后自动聚焦 Paste Area，只监听该区域的 `paste` / `drag` / `drop`；一次可加入多张图片，也可反复追加。待添加图片先进入预览网格，可逐张移除；取消不保存，确认后才批量写入 AttachmentRepository。
- 剪贴板图片生成 `pasted-image-YYYYMMDD-HHmmss-001.ext` 形式的唯一文件名，同一批次按三位序号递增，并与上传图片复用同一个 AttachmentRepository 保存服务。
- 第一张成功上传的图片在尚无款式图时自动成为款式图，后续上传不自动覆盖。
- 基础信息右侧款式图读取 `styleImageAttachmentId`，点击后进入同一图片预览。
- 删除当前款式图必须经过二次确认，确认后款式图引用清空，不自动选择替代图片。
- 文件支持上传、文件名/类型/大小/上传时间/上传人展示、下载和删除；没有 PDF/Word/Excel 在线预览。
- 历史 Revision 可预览和下载，但不能上传、删除或修改款式图。
- 单款 SalesOrder 复用同一附件 ID 与 IndexedDB Blob；报价生成订单时复制附件引用，翻单继承引用。订单附件面板可上传/下载/预览并修改引用，但不会复制或直接删除底层 Blob。

## Business rules

- QuoteRevision 只保存附件引用快照：`imageAttachmentIds[]`、`fileAttachmentIds[]`、`styleImageAttachmentId`。
- 款式图只是图片附件 ID 引用，不复制文件。
- 创建新 Revision 时深复制附件 ID 数组；底层 Blob 不复制。
- 新 Revision 新增附件不修改旧 Revision 的引用数组。
- 从当前 Revision 删除继承附件时，只要其他 Revision 仍引用它，底层 Blob 必须保留；无引用 Blob 在保存报价后清理，放弃未保存修改不会误删原附件。
- 历史只读 Revision 的附件关系不可变。
- 图片重命名只更新 AttachmentRepository metadata，保留原附件 ID、Blob、MIME 和扩展名，不改 QuoteRevision 的附件引用快照。
- 粘贴图片与上传图片遵守同一款式图规则：款式图为空时第一张成功保存的图片自动成为款式图，已有款式图时不覆盖。
- 批量确认采用全批次成功语义；中途保存失败时补偿删除该批已写入项，并保留 Modal 中的待添加图片供用户重试。
- 不支持视频附件。
- 删除 Quote 附件 Blob 前必须同时确认没有任何 Quote Revision 或 SalesOrder 引用；从订单移除附件只移除 SalesOrder 引用。

## Data model

`features/quote-center/model/quote-attachments.ts`：

```ts
AttachmentViewModel {
  id
  name
  mimeType
  size
  kind: "image" | "file"
  storageKey?
  createdAt
  createdBy
}
```

QuoteRevision 的附件字段位于 `quote-view-model.ts`。旧 `garmentMedia` / `quoteDocuments` URL 数组仅作为 mock 数据兼容字段，新代码不再向其中写入。

## API and persistence

- 抽象接口：`features/quote-center/repository/attachment-repository.ts`，包含 metadata `rename(id, name)` 能力。
- 当前实现：`indexeddb-attachment-repository.ts`。
- IndexedDB database：`zhixu-quote-attachments`；object store：`attachments`。
- metadata 与 Blob 存在 IndexedDB；Quote mock repository 的稳定 localStorage envelope 中只保存附件 ID，不保存 Base64/Blob。旧 sessionStorage 只作为 Quote 数据迁移来源。
- 当前正式 Browser 路径没有 Server 上传 API、对象存储、服务端病毒扫描或跨设备同步；Q4A 的独立 Server API 见下节，不代表已切换正式 UI。

## Q4A Server foundation（工程实现；未真实激活）

- `0008_quote_attachments.sql` 定义 `quote_attachments` metadata/lifecycle 和 `quote_revision_attachments` 有序关系；UUID 由 Server 生成，关系精确 FK 到 `(quote_id, revision_id)`，一个附件可被多个 Revision 引用。同一 Revision 附件不可重复、款式图最多一个且必须是 image。PostgreSQL 不保存 Blob/Base64；metadata 包含原始/显示名、MIME、大小、SHA-256、kind、provider/container/key、可信创建人/时间及 upload token。
- `server/attachments/repository.ts` 持有事务、Revision/关系读取与兼容镜像投影；`service.ts` 负责授权、上传一致性及业务命令。`storage.ts` 是 provider-neutral put/head/get/remove interface；Q4A 只有 disposable-test 内存 adapter，正常 Server runtime **不默认配置 storage**，访问附件 API 会 fail closed。Production Object Storage provider/bucket、凭据与部署仍待选定；`remove` 只是未来 GC 能力，Q4A 从不调用。
- API 为 `/api/v1/quotes/:quoteId/revisions/:revisionId/attachments` 的 list/raw upload，`/:attachmentId` metadata/rename/unlink，`/:attachmentId/download`、`/:attachmentId/link` 和 `/style-image`。上传为 bounded raw binary（非 Base64 JSON），`name`/`kind` 查询参数、`Content-Type`、`Idempotency-Key` UUID 和 `X-Quote-Version`；mutation 仍需 exact Origin + `X-Zhixu-Request: 1`。服务端计算 SHA-256、验证图片 JPEG/PNG/WEBP signature；普通文件只拒绝 video、无效 MIME 与已作为图片的 MIME。100 MiB 是 Q4A 技术内存上限，不是最终产品大小/文件类型政策；产品政策仍待确认。
- 读/下载需可信 `quote.view`，上传/重命名/关联/移除/款式图需可信 `quote.edit`；历史 Revision 关系不可改，通用 Quote PUT 不能直接改已有附件引用。创建继承 Revision 时从关系表复制同一附件引用而不复制 binary。关系表为 Server 权威；Revision JSON 中三个既有 ID 字段是同事务兼容镜像。删除当前关系不会删除 object；无引用 metadata 标为 `pending_cleanup`，没有自动 GC。
- 上传先写 `pending_upload` metadata，再 PUT/head 校验对象，最后在 PostgreSQL 一次事务中提交 available+关系+兼容镜像+Quote version+可信 OperationLog。PUT 失败或事务失败保留可识别的 cleanup 状态；对象存储与 PostgreSQL **不是 ACID 跨系统事务**。同一上传 token 重放成功结果或 fail closed，绝不默默创建第二份。失败/不确定响应要按 token 查询，不得盲目换 token 重试。
- Q4A 没有修改 Browser `AttachmentRepository`、IndexedDB、localStorage namespace、Quote 编辑器或 Order attachment wiring。旧 Browser blob/ref 在 Q5 projection 中清零但源数据仍保护。

## Q4B isolated UI candidate（未部署/未切正式路由）

- 同一个 `QuoteAttachmentPanel` 通过高层 `QuoteAttachmentController` 复用现有图片/文件、粘贴/拖放、预览、下载、命名、移除与款式图 UI。默认 Browser controller 继续使用原 `indexedDbAttachmentRepository`、`saveQuoteAttachments` 和同一 localStorage/IndexedDB 语义；未改变正式 `/quote-center`、`/quote-center/new`、`/quote-center/detail` 或 SalesOrder 的附件 authority。
- 仅独立 `/quote-center/server-edit?id=...` 注入 Server controller/typed Q4A client，显式标记 `Source = PostgreSQL`、`Attachments = Server candidate`、`Production cutover = NOT ACTIVE`。请求使用同源 credentials、mutation boundary、expected Quote version 与每个 File 一次逻辑尝试的稳定 UUID `Idempotency-Key`，不提交 caller actor/attachment ID/hash/storage key。下载走 authenticated binary Blob/object URL，并在组件卸载/切图后 revoke。
- Server 每次成功命令读回该 Revision 的权威关系列表，按 Server 返回版本更新 writer 的 `expectedVersion` 与三个附件镜像；其它未保存 base/cost draft 和 dirty baseline 均保留。409、传输不确定或 503 不自动重试/回退 Browser，要求显式重新读取核对。多文件顺序上传并逐次链式推进版本；失败仅报告已确认完成数量及不确定状态，不宣称跨 PostgreSQL/Object Storage 的全批次 ACID 回滚。UI“删除”仅 unlink 关系，不物理删除 object。
- 历史 Revision 由 Q4A API 保持只读；当前 writer 仍只编辑 default Revision，不新增完整历史导航。继承的同一 attachment metadata 名称可由多个 Revision 共享；D-012 仅定义引用快照，未确认历史显示名是否必须冻结。为避免当前改名影响历史显示，Server candidate 暂时禁止对被历史 Revision 共享的附件重命名。正式产品规则仍 **USER DECISION REQUIRED**；Browser 现有 rename 行为未改。款式图只属于每个 Revision 的关系属性。
- Q4B 仅前端工程 candidate。真实 PostgreSQL 0008 未应用，真实 3001 未部署，正常 Server runtime 没有 production Object Storage adapter，附件 API 可按 Q4A 规则返回 503。Q5 historical Quote migration、正式 Quote writer cutover、附件 provider/security/GC 均仍需独立 Gate。

未来正式 Server cutover 应使用 Q4B 高层 controller 及受控部署，不把关系/版本命令硬塞进低层 Browser `AttachmentRepository`。

## Q4C-A S3-compatible adapter（工程实现；未生产激活）

- `server/attachments/s3-storage.ts` 基于 S3 SDK v3 实现 provider-neutral `AttachmentStorage`：PUT 按 MIME 设置 Content-Type，计算 lowercase SHA-256 并写入对象 metadata；HEAD 读取 ContentLength/sha256；GET 返回 Node stream；remove 仅为 interface/isolated test，runtime 不自动调用、无 GC。HEAD 404 会额外执行 HeadBucket 确认 bucket 存在，避免把错误 bucket 误判为缺对象；因此未来生产凭据需要允许此只读检查，否则会 fail closed。认证/网络/provider 故障以安全 storage failure fail closed，不转储 SDK 错误。
- `server/config.ts` 仅在 `ZHIXU_ATTACHMENT_STORAGE=s3` 时要求 `ZHIXU_ATTACHMENT_S3_ENDPOINT`、`_REGION`、`_BUCKET`、`_ACCESS_KEY_ID`、`_SECRET_ACCESS_KEY`；`ZHIXU_ATTACHMENT_S3_FORCE_PATH_STYLE=true|false` 可按 provider 设置。生产 endpoint 必须 HTTPS，disposable MinIO 允许 HTTP。无配置时保持原 503，不默认启用内存 adapter；密钥不进入 build-info、日志、Browser 或 OperationLog。
- 对象键仍由 Q4A service 生成 `attachments/<attachment-uuid>/original`，不使用文件名、Quote 编号或本地绝对路径。Browser 仍通过织序 Server API 下载，不直接访问 bucket。隔离 MinIO + PostgreSQL 集成验证 PUT/HEAD/GET、大小/hash/MIME、错误凭据/bucket/网络 fail-closed 及 Service 上传→关系→下载；无真实 bucket、生产 provider、真实 0008、Ubuntu 部署或 Browser authority 切换。

## Future production architecture — USER CONFIRMED

### HISTORICAL: Q4C-B tooling before real run（工程/disposable only，2026-10-08）

USER CONFIRMED infrastructure（不是本代码 Gate 实测）：Tencent COS 私有 bucket `weaveops-prod-1501437430` 已建立，region `ap-hongkong`，endpoint `https://cos.ap-hongkong.myqcloud.com`，`forcePathStyle=false`；无 CDN、anonymous access、public read 或 static website。CAM 子账号 `weaveops-cos` 的凭据由用户安全保存。宁波 Ubuntu `weaveops-server` 的 Python SDK 1 MB PUT 已 PASS；不重复该测试、不接触原 `connection-test/*` 对象。直接复用 bucket，runtime `storage_container` 无特定命名依赖；早期 Q4A/C-A 的“provider 未选”是工程 Gate 历史状态。

`scripts/preflight-object-storage.ts` / `npm run preflight:object-storage` 与 Server runtime 共用纯 `storage-config.ts`；不读取 `.env` 文件、不调用 Server startup、DB 或 auth。配置仅来自 process environment：`ZHIXU_ATTACHMENT_STORAGE=s3`、`ZHIXU_ATTACHMENT_S3_ENDPOINT`、`_REGION`、`_BUCKET`、`_ACCESS_KEY_ID`、`_SECRET_ACCESS_KEY`、`_FORCE_PATH_STYLE`。CLI 缺省按 production 校验 HTTPS；disposable 测试显式使用 test。Endpoint credentials/query/hash、空凭据、非法 region/bucket/style 拒绝；错误不打印值。真实 secrets 仅在用户环境中安全注入，不写 Git、文档、CLI 参数或聊天。

Probe boundary 与正式 `attachments/<uuid>/original` 独立且不可由 caller 覆盖：每次 `crypto.randomUUID()` 生成唯一 `zhixu-preflight/<uuid>/probe`，64 KiB `randomBytes`，计算 lowercase SHA-256；依次 HeadBucket → PUT（exact length、octet-stream、sha256 metadata）→ HEAD 三项校验 → GET 完整 length/hash 校验 → 精确 DELETE → HEAD 404 + HeadBucket 证明 bucket 仍存在。所有阶段含 GET body 都有 10s timeout/AbortSignal，SDK 最多 2 attempts、使用同一 key。没有 LIST、multipart、public ACL、bucket administration 或 bulk delete。

PUT 可能成功后的失败也执行精确 key best-effort cleanup。删除/absence 不能证明时输出 `FAIL_CLEANUP_REQUIRED` 与安全 bucket/probeKey；不得宣称 PASS。退出码非 0；不会物理删除正式附件、任意已有对象或 prefix。原始 SDK error/request/header/body 不进入 stdout/stderr/evidence。

Evidence `zhixu-object-storage-preflight.v1` 包含安全 endpoint origin、region/bucket/style、key、bytes/hash、各 stage/cleanup flags、timings 和 UTC start/end。可选 `--evidence <absolute path>` 在 network 操作前 exclusive 新建文件，不覆盖已有证据；缺省只输出 stdout JSON，不默认写仓库。**它不证明 privateBucket、runtimeConfigReviewed，也不是 Q5 `quote-object-storage-readiness.v1` final proof。** 后续独立 activation Gate 要另核 private bucket、正式 runtime 配置与 evidence，再生成 Q5 proof。

最小 CAM 目标：bucket HeadBucket；`zhixu-preflight/*` PutObject/HeadObject/GetObject/DeleteObject；`attachments/*` PutObject/HeadObject/GetObject，DeleteObject **explicitly denied**。不要求 LIST/GetBucket listing、DeleteMultipleObjects、multipart、public ACL 或 bucket 管理，不为工具扩大权限。

未来用户 Ubuntu 独立运行（PR 合并后，secrets 仅安全注入环境）：

```sh
npm run preflight:object-storage -- --evidence /absolute/private-evidence/cos-preflight.json
```

本 Gate automated tests 仅 disposable MinIO/generated credentials，既有 adapter 回归仅 disposable PostgreSQL；不访问 Tencent COS。**Official Q4C-B real Tencent preflight NOT RUN，真实 0008 NOT EXECUTED，真实 PostgreSQL UNCHANGED，Quote migration NO，runtime deployment NO，Q5 Execute NOT AUTHORIZED，Quote/现有附件 authority BROWSER。** 运行时 S3 adapter 的逐操作公网 timeout 未在本 PR 改动，仍须后续 activation review；工具 PASS 不代表 runtime 生产激活或生产 ready。

### Confirmed production attachment boundary

以下是 Quote Production 的已确认目标与 migration 边界；其中 schema/API 的工程基础已由 Q4A 实现但未生产激活：

- 当前 Browser IndexedDB Quote attachment blobs 不作为 Server Quote migration source，现有 QuoteRevision attachment references 也不迁移为正式关系。新 Server attachments 在 Quote cutover 后从空的正式 attachment domain 开始。
- 旧 Browser blobs 和引用不是损坏或 disposable test data；migration development、production acceptance 与 rollback window 内均保持原状。删除需要后续独立 destructive-data authorization。
- Server attachment metadata 与 Quote/Revision business relationships 持久化在 PostgreSQL；图片/文件 binary content 持久化在 Object Storage。VPS local filesystem 和 PostgreSQL large binary 均不是 production source of truth。
- Metadata 所列 UUID、文件名、MIME、大小、hash、kind、provider/container/key、可信 actor/time 与 lifecycle 已在 Q4A schema 中实现；Object Storage provider、生产配置、大小/文件 type 产品政策仍未冻结。
- PostgreSQL 保存稳定 storage identity/key，而不是 server-specific absolute filesystem path。推荐 key 形态为 `attachments/<attachment-uuid>/original`，不使用易变化的业务名称组织 object identity。
- 同一 Object Storage 继续使用时，更换 VPS 应只需部署兼容应用、移动/恢复 PostgreSQL、重建配置与 secrets、验证并切换 DNS，不应再次搬迁 attachment blobs。
- Local filesystem / IndexedDB 可以继续作为 development adapter，不能据此宣称 production attachment architecture 已完成。

完整 Quote-first rollout、migration transformation 与 rollback 原则见 `QUOTE_PRODUCTION.md` 和 `DATA_LIFECYCLE.md`。

## Frontend behavior

- 主组件：`features/quote-center/components/attachment-panel.tsx`。
- 基础信息款式图：`quote-base-info.tsx`。
- 页面接线：`quote-editor.tsx`。
- 订单接线：`features/order-center/components/order-attachment-panel.tsx` 与 `order-pages.tsx`。
- `quote-editor.tsx` 将附件放在“其他费用”之后、当前报价表单的最后，并置于历史成本的禁用 `fieldset` 之外，以保留历史附件的预览和下载能力。
- Modal 通过 Portal 放在页面主 Form 外，避免嵌套 form，同时复用 Foundation Modal。
- Blob 预览使用临时 object URL，并在组件清理时释放。
- 待添加图片使用组件内 `pendingImages` 和临时 object URL；移除、取消、确认成功或组件卸载时释放对应 URL。
- 下载通过 Blob object URL 或旧 mock URL 触发浏览器下载。
- 可编辑图片菜单顺序为设为款式图、编辑名称、下载、删除；名称 Modal 默认带出现名，保存后立即更新卡片，并由 IndexedDB metadata 保证刷新后仍存在。
- 图片预览 Modal 采用受视口约束的纵向 flex 布局；Preview Stage 可收缩且图片使用 `object-fit: contain`，Footer 固定保留并允许窄屏换行。
- 可编辑 Revision 的图片页签提供“从相册选择”“拍照上传”“粘贴图片”；相册 input 使用 `accept="image/*" multiple`，拍照 input 使用 `accept="image/*" capture="environment"`，不支持 capture 时仍回退为标准图片文件选择。
- 手机上传继续经过 `saveQuoteAttachments` 与同一 IndexedDB AttachmentRepository；`savingRef`/uploading 阻止重复提交，并以状态和 Toast 反馈结果。

## Important constraints

- 不得把大文件转为 Base64 写入 localStorage/sessionStorage。
- 不得因为删除当前 Revision 的引用而破坏历史 Revision 仍使用的 Blob。
- 文件 Tab 不增加在线 Preview。
- 不得允许历史 Revision 修改附件关系。
- 不得把附件塞进 PriceVersion；附件属于完整 Quote Revision。
- Quote 保存与附件 Blob 保存当前是两个本地存储事务，真实后端阶段需要设计一致性和孤儿文件清理。

## Tests

`tests/quote-attachments.test.mjs` 覆盖：

- 第一张图片自动成为款式图
- 第二张图片不覆盖款式图
- 切换/删除款式图
- 图片前后预览
- 文件无在线 Preview
- Revision 引用继承和历史隔离
- 历史只读保护
- IndexedDB/no Base64 存储契约
- 粘贴文件名、Repository 保存、第一张/不覆盖款式图、非图片 Clipboard 和局部 paste listener
- 批量 Clipboard、批量 Drop、重复追加、待添加移除、确认后保存、失败回滚
- 横图/竖图/方图 contain 规则与 Preview Footer 可见性契约

## Known gaps

下面旧 IndexedDB gaps 属于 Browser 路线，不代表显式 Server 附件没有大小/hash 保护。

- IndexedDB 只在当前浏览器设备可用，不是生产级共享附件存储。
- 报价整体删除后的孤儿 Blob 尚无回收任务。
- 没有上传进度、大小上限、文件哈希、重复检测和安全扫描。
- 系统相册与摄像头 UI 需要目标手机实机验收；自动浏览器已通过文件注入验证多图、首图款式图与不覆盖既有款式图。

## Quote trial Server runtime protection（2026-10-09，未真实部署）

S3 adapter 保持原对象身份与 bounded retry，连接5s、socket/request30s、单次请求30s、GET headers 后整体读取90s硬上限；超时真实 abort/destroy，不只 Promise.race。下载消费者断开传播到上游；安全失败无 SDK message/cause/credential。403不伪装成缺对象，404仍须确认 bucket。实际 SDK 受控慢响应/断流/取消/不可达8/8，本地 MinIO adapter2/2；不重测真实 COS。

实际 session/server/server/writable production 候选镜像在隔离 TLS/MinIO/私有 PostgreSQL 中验证：非root1000:1000、文件凭据600与只读 mount、上传/下载字节SHA、重启/重建与数据库+对象独立恢复。最短入口及维护边界见 [试用操作说明](../../ops/quote-trial/README.md)。对象备份只读取数据库 metadata 所拥有的 available 对象（含合法 replay 的未关联对象），不扫描 bucket/接管旧对象；未完成上传或其他 DB clients fail closed。无新增删除/GC，无真实存储操作。目标环境 CAM/挂载与真实部署另行验收。
