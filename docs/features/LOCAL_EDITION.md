# WeaveOps 本机整合版

2026-12-22 · [#201 与检查记录](../tasks/active/local-edition-20261222.md) · [D207](../DECISION_LOG.md) · [工作区与业务口径](NEXT_DESK.md)。

## 在 Mac 上使用

打开 WeaveOps.app，复制本机初始密码，再点「启动并打开工作台」。首次使用账号 `weaveops.local`。如已改密，请使用更新后的密码。控制台的使用说明可以离线阅读。点击「停止服务」让服务退出，点击「停止并备份」前请先保存未提交的编辑。

[控制台](../../scripts/local-edition/macos/Launcher.swift)通过[独立运行目录](../../scripts/local-edition/macos/Installation.swift)调用本机操作，不内嵌口令、业务数据或数据库地址。打开窗口只做状态检查，点击启动后才在默认浏览器中打开工作台。初始密码只应本人点击复制。使用本机剪贴板并标记敏感、临时内容，退出时或计时到期后清除尚未被替换的值。控制台依赖当前用户的本机运行目录，单独复制应用到其他用户或机器无法完成安装。

## 运行边界

本机整合版供当前 macOS 用户使用。工作目录在用户资源库的 Application Support/WeaveOps/Local-20261222，根目录和数据库目录仅本人可访问。实际入口绑定 127.0.0.1 的 3217 端口，数据库使用专属 Unix socket。业务写入只保存到本机副本。关闭浏览器不会停止服务。旧版 3196 演示环境的启动器、账号、订单与附件继续独立。

- 来源为一次性只读业务快照。WeaveOps 与 Cargo-GPS 取自各自的事务时点。追踪记录仅按同一实体来源和合同号关联。不能拿快照时间代替实际采集时间，不能把未匹配解释为零，不能把 GPS 的排单、到厂量或历史采购自动变成本机操作。
- [入口](../../server/local-edition/server.ts)核对安装标识、账本、数据时点、物料确认、GPS 和全部可用附件。使用 quote_trial、已有 Server 会话与逐请求授权。[本机附加授权](../../scripts/local-edition/access.sql)只用于明确的新库初始化。原始密码和会话不迁入。独立账号承接本机操作，权限、报价和导出规则与同版本 Server 一致。
- 禁止使用普通演示 Seed 或覆盖旧目录修复故障。启动只检查当前状态，不自动初始化、迁库或采集。同步请求会被拒绝。整合版不创建定时采集或开机自启任务，不向远程业务系统写入。签收与部署仍须另行决定。
- [本机权限和 Cookie](../../server/auth/session.ts)使用实例名称隔离。冷备含有效会话的校验值时，演练目录仍不能以原 Cookie 或重命名的 Cookie 复用原登录。原库会话不因此撤销。标准 Server 保持原协议。

## 构建和操作

以独立工作树构建 Next 客户端后运行 `npm run server:build`。客户端构建会清理 dist，因此服务端须最后编译。Node 24、PostgreSQL 16、客户端工具、本机账户与通过检查的已初始化副本均在私有目录中。按实际操作系统提供工具，打包脚本不安装缺少的软件。

从干净工作树执行 `node scripts/local-edition/package.mjs "$ROOT"`。ROOT 为上述私有绝对目录。脚本新建 releases 下的版本，按构建标识、导入关系和依赖清单复制客户端、服务端、解码进程、模板与迁移脚本，输出目录名。不会复制业务数据、激活版本或更改其他程序包。测试用 `--candidate` 包只能启动 trial 编号实例。

[控制器](../../scripts/local-edition/control.mjs)在打包完成的目录中使用。以下命令中的 RELEASE 为该次输出的目录名。缺少运行记录时先检查现有文件和备份，不要从 Git 猜测实际安装位置或内容。

```sh
"$ROOT/runtime/node" "$ROOT/releases/$RELEASE/control.mjs" status
"$ROOT/runtime/node" "$ROOT/releases/$RELEASE/control.mjs" start
"$ROOT/runtime/node" "$ROOT/releases/$RELEASE/control.mjs" stop
```

应用启动前检查程序文件、目录权限、数据库配置、进程归属、专用端口与实例身份。并发操作通过 macOS shlock 互斥。重复启动复用同一实例。端口、进程或目录不符即拒绝接管。仅对已核实的本机进程请求正常退出。日志和初始凭据留在个人目录，备份、凭据和实际业务资料不得提交或共享。

### 构建本机入口

在同一版本的干净工作树中，运行 `sh scripts/local-edition/macos/build.sh "$RELEASE" "$NEW_APP_PATH"`，目标须为不存在的绝对 .app 路径。[构建脚本](../../scripts/local-edition/macos/build.sh)用本机 Swift 和系统工具，沿用品牌图标、资源与[内置说明](../../scripts/local-edition/macos/QuickStart.html)，验证程序清单、编译、做本机签名和启动前检查。不会替换旧应用、登记后台任务或自动打开业务页。签名仅用于本机，未做 Apple 分发签名或公证。

单独构建带 `--preview` 的调试副本才包含[窗口及剪贴板自测](../../scripts/local-edition/macos/Preview.swift)。正式版不提供写入演练数据的调试命令。已签名程序的 `Contents/MacOS/WeaveOps --check-installation` 可读取本机状态，输出只含版本、实例标签和启停状态。

## 停止、备份和恢复演练

先保存编辑中的内容。[备份工具](../../scripts/local-edition/backup.mjs)停止本机服务，确认数据库正常停机并校验数据页。每次在 backups 下新建独立目录，配套保留数据、附件、单位凭据、Cargo-GPS 快照、本机初始账号及来源标记。复制后再做清单、内容摘要和页校验，最后写入 COMPLETE。未完成的目录不能恢复。备份含敏感业务和登录信息，目录权限不能替代加密与离机保管。

```sh
"$ROOT/runtime/node" "$ROOT/releases/$RELEASE/control.mjs" backup
"$ROOT/runtime/node" "$ROOT/releases/$RELEASE/control.mjs" verify "$BACKUP_ID"
"$ROOT/runtime/node" "$ROOT/releases/$RELEASE/control.mjs" restore-drill "$BACKUP_ID" "$UNUSED_TRIAL"
```

BACKUP_ID 取备份输出，UNUSED_TRIAL 只接受不存在的 trial1 至 trial999。恢复前再次核对原包，复制后逐项比对，最后仅在新目录改用独立 socket。不会切换在用实例。对该演练目录的 `start`、`status`、`stop` 需将同一个编号作为操作后的最后参数，端口为 3280 加编号。不得使用实际交付库做演练写入。更换磁盘、系统、数据库版本或生产环境须另行制定恢复和切换方案。

## 工程验证

- `node --test tests/local-edition.test.mjs` 检查损坏、越界、链接、权限、重复目标、未正常停库及备份完整性。
- [隔离检查入口](../../scripts/local-edition/check.mjs)分为 database 和 browser 两组。默认 Docker，显式配置 WEAVEOPS_TEST_PG_BIN 和可选 WEAVEOPS_TEST_PG_CLIENT_BIN 使用新建 PG16。浏览器使用 CHROME_PATH。具体口径及未覆盖项见[检查记录](../tasks/active/local-edition-20261222.md)。
