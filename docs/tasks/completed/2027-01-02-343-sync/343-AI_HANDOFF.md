# 织序 Next · #342 登录首屏与手册

2027-01-02 · `fix/342-next-login-privacy` · main **418778a833fa632f94588b9d93747387ab1285ba** · [用户决定 v1](https://github.com/clearisok/zhixu-erp/issues/342) · [实现与检查](../../../tasks/active/issue342-login.md) · [前一版接力](../../../tasks/completed/2027-01-02-before-342/AI_HANDOFF.md)

分支起点与 main 一致，工作树干净。Next 使用可信会话决定登录前可见内容，登录后的导航、角色和安全回跳沿用原逻辑。D342 限定 Next 身份核对与手册范围。普通 Server 保留 D-148。

[实现提交](https://github.com/clearisok/zhixu-erp/commit/6d2567298940465566eff9c4192723f51e347358)已核实送达。已绑定 D342，完成[入口测试](../../../../server/integration/next-login-entry.integration.test.mjs)、全量源码测试和发布基线检查。后续在 [#342](https://github.com/clearisok/zhixu-erp/issues/342) 核对最终提交、PR 和远端检查。未授权合并、部署或代用户验收。
