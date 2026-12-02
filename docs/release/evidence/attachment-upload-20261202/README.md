# 2026-12-02 Issue183 附件回归截图

这是实际ERP正式报价页的**隔离合成数据**，不是Staging上传验收。构建源码 **7aaa99530287db46b141c6fa648439c4d7528d10**，build attachment-fix-7aaa-windows，Server authority；后续仅测试driver/文档/截图改变，产品代码一致。实际Node API、临时PostgreSQL、MemoryAttachmentStorage及独立Chromium profile，没有接真实报价、COS或业务数据库。

- [1440桌面](synthetic-prj-1440.png)
- [390手机](synthetic-prj-390.png)

每宽先上传一个空MIME的279×1024字节合成.prj，再验证空文件拒绝和部分批次成功、其它草稿仍可保存。截图有两个文件是**两次明确选择上传**，不是自动重试或未知结果后重复上传。之后额外验证网络未知、201后GET失败、保持草稿/阻止写入与显式核对，两个宽度全部通过；表格可在自己的容器内横向滚动，无整页溢出。

文件只是合成二进制，不冒充用户原始CAD文件或内容格式解析验收。下载实际字节及SHA-256一致。没有覆盖旧冻结截图/证据ID或改变能力状态。完整命令、失败记录及版本边界见[任务](../../../tasks/active/quote-attachment-upload-fix-20261202.md)。
