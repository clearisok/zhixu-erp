# Next 经纬标志 · #311 v1

[方案](https://github.com/clearisok/zhixu-erp/issues/311) · [Codex 转录用户决定](https://github.com/clearisok/zhixu-erp/issues/311#issuecomment-8209406591) · 2026-12-30 12:02:50（上海时间）

> 把登录页、左侧栏和浏览器标签页的logo也统一换成B款经纬

沿用[五款对比中选定的 B 款](issue304-home-screen.md)。以设计包中的[标准版独立 SVG](../../../public/branding/jingwei.svg)取代原蓝底叠层标志，文件与原稿逐字节一致。登录卡片直接使用蓝色图形，侧栏在原 33 像素方框内用白底衬托。标签页使用新文件名，减少旧图缓存。文字、导航和手机主屏幕不变。

## 本机 Chrome 复核

使用隔离数据和全新浏览器配置。以下为 2 倍像素密度的实际页面截屏，桌面仅截取登录面板与侧栏顶部。手机为 390 像素宽的浏览器模拟。

| 登录页 | 侧栏 |
| --- | --- |
| [桌面登录](evidence/issue311-jingwei/login.png) | [展开](evidence/issue311-jingwei/expanded.png) |
| [手机登录](evidence/issue311-jingwei/mobile.png) | [收起](evidence/issue311-jingwei/collapsed.png) |

- 普通构建的入口、登录和报价仍使用原图标。Next 构建的 51 个应用页面均只有一条标签图标声明。匿名请求能够直接读取与原稿相同的 SVG，主屏幕清单及三张 PNG 未变。
- Chrome 在登录页、登录后报价中心、网页帮助实际选用 `/branding/jingwei.svg`。侧栏收起后图标仍居中。移动端导航抽屉仍为文字标题。
- 运行 next-identity-ui、next-help-ui 和 toolbox-site 三组集成测试，覆盖登录退出、主屏幕清单、侧栏对齐、工具箱正常页和网页帮助。保留独立工具原有资源和错误页安全策略。排单预览增加同源静态资源映射。

## 发布后验收

分别在新标签中打开登录页及登录后的工作台，检查两处图形和标签图标。收起再展开侧栏，核对图形和导航对齐。浏览器可能缓存旧页签，需在实际设备复核。回退时还原本次引用和样式，保留 #305。无数据库变更。
