# 织序 Next · 手机主屏幕

2026-12-30 · main **c397116beb0f54e674bcaeaa7a39a980a27c6d14** · [#304 v1](tasks/active/issue304-home-screen.md) · `fix/304-next-home-screen`

Next 登录页和业务页向手机浏览器提供 B 款经纬图标与默认名称 `Weaveops`。本机构建和 Chrome 隔离登录测试通过。与 #296 整合后需核对 CI 和当前运行版本。手机系统的添加弹窗与实际主屏幕待验。

[前序报价中心及数据限制](tasks/completed/2026-12-30-before-home-screen-304/CURRENT_STATE.md)

## 上一版交接记录 · #296

2026-12-30 · main **fefd41aec172722c895932db692087c7029133bb** · [#289 v2.1](tasks/active/issue289-mixed-drafts.md#v21-个人账号与采集账号同名) · [#296 发布范围](https://github.com/clearisok/zhixu-erp/issues/289#issuecomment-8207488658)

本分支保留 [#275 报价精度与确认保护](tasks/active/issue275/quote-accuracy-v38.md)及 [#300 订单同步与待定颜色](tasks/active/issue300-orders.md)。开票历史支持更正件与原件对照，内销和退税候选可合并为一张付款申请草稿。个人与采集账号可以同名，各自登录，个人申请逐步核实起始会话。沿用现有数据库，无新增迁移。

v1 已单独开启指定员工的草稿权限。v2.1 需经 CI、合并和配对发布。新旧版本混用时关闭专用入口，复核后只允许指定本人确认。真实席位、来源可用性及回执待本人办理时核实。

[#289 同号修订](tasks/completed/2026-12-30-289-296-integration/289-CURRENT_STATE.md) · [主线报价、订单与采集](tasks/completed/2026-12-30-289-296-integration/main-CURRENT_STATE.md)
