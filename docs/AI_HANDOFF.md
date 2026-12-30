# 织序 Next · 同步记录 v1

2026-12-30 · main **fefd41aec172722c895932db692087c7029133bb** · [#298 同步记录 v1 本机验收](tasks/active/issue298-sync-audit.md)

[同步审计](features/AINUOKE_SYNC_AUDIT.md)增加待应用保护、导出范围确认、快捷筛选与键盘焦点恢复。仅在本机用隔离样例验收，保留正式登录与双权限。Safari 已核对跨页文件与详情返回。补充结果播报、按钮业务名称及跳到分页。自动语音可能被打断，可从查询和已选的仅失败开关复核总数。多尺寸修复涵盖两视图的操作列、切换定位、触控输入和手机详情宽度。详见[复测步骤](tasks/active/issue298-sync-audit.md#多尺寸复测)。本机复验发现无效条件会反复报 HTTP 400，已在查询前提示并保留原列表。待用户验收。未合并或发布到共享环境。

[PR #299](https://github.com/clearisok/zhixu-erp/pull/299) 已在独立分支依次对齐报价与订单更新。保留双方发布证据和[两份 UI 文件的影响记录](release/ui-changes/issue298-sync-audit.json)。按本页顶部的 main 执行发布检查，验收限本机隔离实例。

## 主线历史 · 报价精度与确认保护

[PR #303](https://github.com/clearisok/zhixu-erp/pull/303) 已合入主线。以下保留合入前的记录。

2026-12-29 · main **4c934a4ee527980686261ee379856b504fb24250** · `feat/quote-accuracy-275` · [#275](https://github.com/clearisok/zhixu-erp/issues/275)

[开发授权与分阶段范围](tasks/active/issue275/quote-accuracy-v38.md)。v3.7 已实现金额、成本复核、对比与内部导出，v3.8 覆盖首次确认及跟进订单的逐色采用。v3.7 提交为 `69fb20e7a097d167a0fc58eec2f37d8592f9e089`，v3.8 提交为 `625cd3a6410824ee182da7f5c036e8d681eeb89a`。保留既有 0083，禁止改写历史成交。仅交付 PR，不合并、不部署。

[PR #303](https://github.com/clearisok/zhixu-erp/pull/303) 追加[报价页布局调整](tasks/active/issue275/quote-accuracy-v38.md#方案对比布局调整)。当前方案的「配置成本」在成本价下方，历史版本保留只读入口。

[前序订单详情、采集与分码记录及限制](tasks/completed/2026-12-29-before-quote-275-v37/AI_HANDOFF.md)
