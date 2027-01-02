# Next · 登录前的信息保护

2027-01-03 · main **d957991a4d8c2199ec66bde798d61ec537def6cf** · [#369](https://github.com/clearisok/zhixu-erp/pull/369) · [#366 授权和复测](tasks/active/issue366-login.md) · [接力](AI_HANDOFF.md)

Junto Next 在登录前只提供登录表单和必要的品牌资源。登录地址不携带原业务参数，登录成功后可恢复站内目标。内置报价模板去除多余文件属性，保留工作表、公式和权限。无法撤回此前下载的文件和旧缓存。

同步 [#372 演练管理](features/NEXT_DRILL.md)，保留正式备份只读、禁止自动删除的约束。演练管理执行状态见 [#371](https://github.com/clearisok/zhixu-erp/issues/371)。

[#365 付款资料核对](tasks/active/issue359-payment-materials.md)保留原对账权限、本人连接、只读核对和两份 PDF，收票对账保留独立入口。保留 [#364 物料追踪](tasks/active/issue362-material-layout-spec.md)的平铺、字段配置、导出和按规格换算。各需求的验收和部署决定独立。本次仅更新 #369，未合入 main、部署或进行真实业务验收。

[主线状态](tasks/completed/2027-01-03-366-after-372/main-CURRENT_STATE.md) · [同步前状态](tasks/completed/2027-01-03-366-after-372/pr369-CURRENT_STATE.md)
