# 当前：Issue183 报价.prj附件上传修复

2026-12-02；实际main基线 **396b03c443f2170255ea4927e05d5889bdcb4b96**，独立分支fix/quote-attachment-upload-reconcile，起点clean。用户明确要求测试并解决上传错误，补充单个279KB .prj；[授权、复现与阶段结果](tasks/active/quote-attachment-upload-fix-20261202.md)。不改原178分支或Staging集成分支，无新合并/部署授权。

隔离真实API复现File.type空值导致415；原controller将明确拒绝包装为可能已提交并锁定编辑。修复文件类型缺失时使用既有通用二进制MIME，服务器类型/图片签名/大小校验不改。只对确定发生在写入前的精确校验拒绝释放该次上传锁，保留已完成前缀、mirror、最新CAS和其他草稿；201后GET失败、网络、auth/409/5xx继续核对且不自动重试。Browser/历史共享附件/权限/数据库和真实业务数据保持。

当前客户端/持久化24通过、真实API6通过（独立批次，完整日志见任务）；Typecheck通过，Lint/build/根与发布门禁/真实Chromium待完成。Staging真实D2074只读version4、2图片0文件，无上传造数；本轮SSH别名不可解析，未取得该次真实失败响应，线上415根因仍区分推断与隔离确定复现。

原PR178已合并main396b，Staging459005ad是既有保全版本；本轮没有重新部署，历史及问题记录保留在独立集成分支。上一主线共享摘要[逐字归档](tasks/completed/2026-12-02-before-attachment-upload-fix/CURRENT_STATE.md)。Issue183 In Progress，等待完成工程后Review，不关闭。
