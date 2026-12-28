# Next 工具箱 · v1

2026-12-28 · [#279](https://github.com/clearisok/zhixu-erp/issues/279) · [方案 v1](https://github.com/clearisok/zhixu-erp/issues/279#issuecomment-8137871331) · [用户批准](https://github.com/clearisok/zhixu-erp/issues/279#issuecomment-8138444300)

## V3 交互批准与边界

Codex 转录用户决定，2026-12-28 11:54:51 北京时间，来源为工具箱方案会话。

> 批准 #279 方案 v1，按上述范围开发

控制台创建 `feat/module-279`，首次核验 HEAD 与远端 main 同为 `8e18ae7e0fdfe1e87b6cefe385843f1b0d7e5e0e`，工作区干净。仅本机隔离开发。未授权真实助手接入、登录代办、合并、部署或用户验收。

原主菜单在「款式档案」后进入设置。批准的线框在两者间增加一个「工具箱」。桌面侧栏、手机抽屉和全局搜索仅列授权入口。单据上传组提供「发票与合同上传」，对账助手组分开「开票需求」与「发票对账」。整行可操作，搜索先定位，明确点击才在新标签页打开。保留原业务页面、未保存保护和独立助手的确认流程。

## 服务端检查

仅限 Next 员工会话。使用既有不可变公开用户 ID 作为两组显式名单的匹配依据，角色本身不授予工具资格。使用隔离 PostgreSQL、合成角色和保留示例域名，检查默认关闭、逐组授权、撤权、错误地址、同主机不同端口、入口停用、篡改路径、预取及失效登录。仅核对重定向响应，不连接真实助手。服务端编译及 `server/integration/toolbox.integration.test.mjs` 通过。
