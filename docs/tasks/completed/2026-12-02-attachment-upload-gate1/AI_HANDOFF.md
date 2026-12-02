# 接力：Issue183 .prj上传修复

2026-12-02，main基线 **396b03c443f2170255ea4927e05d5889bdcb4b96**；分支fix/quote-attachment-upload-reconcile起点同SHA clean。用户授权测试修复单个279KB .prj上传错误，不推定合并/部署。复现/范围/精确测试边界见[任务](tasks/active/quote-attachment-upload-fix-20261202.md)。

空File.type→空Content-Type→真实API415已隔离复现。修复只为file空MIME提供application/octet-stream；精确upload前校验拒绝释放上传锁且保留草稿/mirror/CAS，其他错误和201后GET失败仍阻断。server/schema/权限/真实数据/Browser存储不改。客户端+持久化24、API6、Typecheck各通过；Lint/build/根与发布门禁/实际1440及390浏览器待完成，不预写PASS。新的回归在原正式quote-server-ui默认套件末尾运行，专用本地模式可单独验收。

真实D2074只读version4、2图片0文件；无该次上传响应日志，415线上解释保留为推断。SSH别名本轮不可解析，未改共享/服务器配置。Staging仍既有459005ad，原178工作树不动。下一步本checkpoint后Linux实际源码验证/构建、隔离浏览器及截图、官方一次交付核实远端后PR。旧接力[归档](tasks/completed/2026-12-02-before-attachment-upload-fix/AI_HANDOFF.md)。
