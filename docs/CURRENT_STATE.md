# 当前：Junto阶段B隔离恢复演练完成

2026-12-03；main **ab855176ee8721ed7e3e049a69850866b9be9269**，PR190三CI通过/普通合并。[实测与限制](tasks/active/junto-stage-b-20261203.md)、[Issue189](https://github.com/clearisok/zhixu-erp/issues/189)、[前一检查点原件](tasks/completed/2026-12-03-before-junto-stage-b-acceptance)。原Staging仍是唯一正式业务数据源，阶段C尚未授权。

源端69.4秒备份维护已完成且服务恢复。新完整配对147表/643单/9报价/16附件，60文件三端大小/hash一致；Junto主库和独立重复恢复库逐表行/5序列及全部角色ACL、170函数、233触发器、1120约束、306索引一致。66项迁移含0061–0067原始Git blob、实际冻结镜像与ledger一致，无0068/新迁移。16对象恢复及浏览器登录下载全部hash通过。

Junto Docker29.10.1/Compose5.8.1正常、SMART PASS；五服务healthy，仅Tailscale HTTPS18443发布。运维main ab855，应用沿用190e业务镜像，不冒称新构建。API/登录/8核心页面与桌面手机PRJ上传拒绝/未知结果/下载通过；2报价/6附件为新合成演练记录，原业务不覆盖。136表完全不变；其余变化仅测试追加、认证/启动元数据，完整差异分类见任务。

已知限制：原损坏PNG缩略图503仍保留；出运来源读取原Staging/Junto均未启用，非迁移回退；社交图metadata仍为原域名。未执行真实艾诺科登录/同步、正式关账或生产执行写入，不能把页面/API读取验收称为这些实业务已执行。

Worker保持停止；两端selected_source_invalid、排队5/running0/unknown0/无租约、cleanup=false。旧空项目、重复恢复库、源库/全部备份/fault保留，不操作Production、不改DNS/Tunnel或Issue174/PR176。正式切换须另批源端冻结/最新配对/新目标恢复/唯一writer开放，不能直接拿含测试记录的演练库切换。

本地文档分支chore/junto-staging-rehearsal；首次push失败且远端分支不存在，本轮NETWORK_DEGRADED，不重复push；最终本地commit/门禁及远端待交付分别记录。业务演练完成不代表文档已远端送达或正式切换获批。
