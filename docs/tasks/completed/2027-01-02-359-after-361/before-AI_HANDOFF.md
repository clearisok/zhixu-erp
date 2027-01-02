# Next · 付款资料核对 #359 v1

2027-01-02 · main **7ec5e8858841a3d128e50e897fc6f62e6275d374** · `feat/module-359` · [PR #365](https://github.com/clearisok/zhixu-erp/pull/365) · [方案与验证](tasks/active/issue359-payment-materials.md)

按[用户补充授权](https://github.com/clearisok/zhixu-erp/issues/359#issuecomment-8308693654)从干净提交 `d5b353ed68389104a21ffb2376e9b1c701a74970` 同步 [#360 上传进度](tasks/active/issue353-upload-progress.md)。保留上传回执、断点续传和合同统一确认。付款页未加载上传脚本，账号切换时应中止本页核对并移除单据。使用模拟上游、临时数据库和真实 Chrome 回归。用户授权止于更新独立 PR，不合入 main、不部署、不操作正式库。真实样本与业务验收待授权。

[同步前的付款接力](tasks/completed/2027-01-02-359-sync/before-AI_HANDOFF.md) · [主线上传接力](tasks/completed/2027-01-02-359-sync/main-AI_HANDOFF.md)

在同步提交 `ad60dcc9cca6647cb807076b04fbd42b4c278432` 复核上传回归、权限切换和打印文件。多文件拦截与截断测试分开核验保存请求和落盘结果。四轮实际 Chrome 通过。旧手工合同并发用例缺少复核步骤，见[测试记录](tasks/active/issue359-payment-materials.md#同步-360-后的测试)。提交前远端 main 已进至 `3f1560333baf1f02ce0082479e5cb1f2c28ef813`。当前为本机检查点，继续按原授权同步后再更新同一 PR。
