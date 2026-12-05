# Junto C当前恢复点：已切换，禁止旧库简单回滚

2026-12-05；branch chore/junto-staging-rehearsal；本阶段起点243bc896a133901c592fd257578e8804acef4622/clean。准备239454e3、冻结配对检查点2c8eb77e；最终文档收口见Git HEAD。NETWORK_DEGRADED，均为LOCAL ENGINEERING，不重复push或假报远端源码已送达。

- 工程main此前核实ab855176ee8721ed7e3e049a69850866b9be9269；业务镜像仍190e452deae52f264474308458f83a41d5fe2d6e，不随运维HEAD升级。正式project zhixu-quote-trial-junto-c20261203，HTTPS仅100.125.216.46:18444；五服务healthy。
- 北京时间12月4日23:51:59维护，23:52:47 T0；12月5日00:05:07入口可能写入，00:05:41 T1外部证书/登录/API通过。已有admission持久回执，禁止自动旧端恢复；故障优先修复Junto，反向完整迁移须另批。
- 全新正式恢复147表/5序列/66 migration，全行/序列/catalog/ACL/checksum一致，8类引用失败0；643单/9报价/16附件。14 API、8页面入口及16附件下载SHA通过，外部HTTPS登录/401/13项读验收通过。不是完整浏览器像素或新业务写入验收；无合成数据/新migration。
- 完整源配对manifest SHA7193eb2e005407554b83a9519d5941f76d6878aacdecba6897d58087b7fcf281；包209018880bytes/SHA78f5dec07d14aa26ec0c72c4b7cb2325df01edecb0561d61f64b71c6c7849ff2，源/本机/Junto相同；全新正式目标实际恢复已验证。目标配置补充包SHAe20fafff0bfc2f00b42bee6d66195ae86331dc94bfaaed329d74e23f2115c4db已异机核对，不是post-T1数据库备份。
- 旧源五服务/LAN/helper均停/restart=no，5条cron HOLD，数据/卷/备份/fault完整保留。演练B的库和对象未覆盖，只关闭app/gateway入口。两端Worker停止，queued5/unknown0/running0，selected_source_invalid与cleanup=false保持；未请求/发布艾诺科。T2独立另批。
- initgroups实际UID/GID1000/groups27,100,983,1000，Docker/schema/MinIO16预检通过；签名更新合法sequence2免密成功、坏签名拒绝、通用root/Docker及额外参数拒绝。Windows/Linux各103测试；只开了一次最终安装认证窗口。00:07:08临时sudo已撤销，operator/update两个入口均sudo -n拒绝；无需再认证或继续源端维护。验证器/公钥/审计root保留，私钥仅本机。
- healthcheck.service失败已定位旧根分区使用率90%，没有改阈值/清理资产；数据分区空间充足。M5 24–48h观察及后续新业务写入完整备份/异机恢复未完成，不能标全部长期验收通过；M6旧资产继续保全。

[详细执行记录](tasks/active/junto-stage-c-direct-20261204.md)、[前一摘要原字节](tasks/completed/2026-12-05-before-junto-formal-cutover-summary)。Production、DNS/Cloudflare、Issue174/PR176不动；不启动Worker，不启用cleanup，不回退/覆盖演练或旧数据库。Issue189保持Open等待用户最终确认。
