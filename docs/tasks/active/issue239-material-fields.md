# Next 物料个人字段组 · Refs #239

2026-12-25 上海时间。[方案与批准记录](https://github.com/clearisok/zhixu-erp/issues/239#issuecomment-8054292396)。Codex 转录用户决定「批准 #239 v1-P，个人独享，同账号跨设备同步」。图 2 滑杆进入「物料设置 → 字段配置」。获批范围为开发并提交评审。

## 版本与数据边界

- #237 和 #238 从 main 184fea93b4f50cb9cbba8198c69c8f2365608ad1 开始，独立提交 11fc0164b266e18cd94bcf397e01437056523922、7e80d43b4a39fa96f26dffa38bdf7cdef84a5232。#240 合入后，核实 main 5fddc5b44d9dc492daf1885da13fc5c83b236930，在其上新建 feat/237-239-next-ledgers，保留原提交与主线证据。交叠仅在项目文档和发布清单。#239 阶段起点 794e929c4465ff08ab32fc33801f4f3dbbc0f490 已核实远端一致，工作树干净。
- [0074](../../../database/migrations/0074_material_field_groups.sql)按内部账号追加有序定义和版本，禁止改删旧记录。[接口](../../../server/cargo/field-groups.ts)复核登录账号、订单和进度读权、写请求来源和前一版本，同账号第二次并发保存返回冲突。不同账号即使组 ID 一样仍相互独立。订单组、需求、原始物料和合同范围不变。
- [允许字段](../../../server/cargo/material-fields.ts)为已有 21 个可见列，按稳定键保存。不开放隐藏的实际需求列。品名保留明细入口，未选工厂款号时平铺列表自动补上。前两个组在固定按钮旁直接点选，其余在「更多字段组」。本机仅记当前个人组 ID。其他设备重新打开或前台定时核对时获取新定义，编辑期间保留原草稿和版本。失效组回到常用列。
- 环境变更需单独授权。按版本依序执行 0073、0074，显式配置运行角色受限读和新增权限。旧应用回退保留表、历史和本机选择，不清理旧键。未获真实业务写入、部署、合并或关闭 Issue 授权。

## 复核路径

1. 在隔离 Next 实例进入 /materials，输入合同条件，点滑杆、新建字段组，搜索到厂相关列，选择全部筛选结果后移入，移除一列并调整顺序。保存后核对快捷组、表头、筛选和明细。切到平铺列表及全部 21 列。
2. 同账号刷新恢复本机选择，另一设备核对定义。改名取消不生效，保存才生效。两个会话交叉保存应拒绝旧稿并保留内容供核对。删除确认后保存，再次查看固定视图。切账号核对隔离。
3. [真实页面脚本](../../../server/integration/next-field-groups.integration.test.mjs)验证桌面和窄屏，包含三组长名称、390 / 900 / 1200 / 1440 像素下按钮边界和更多组。使用全新 Chrome 配置、合成订单与临时 PostgreSQL 16。[接口脚本](../../../server/integration/material-field-groups.integration.test.mjs)使用多个独立登录会话核对同账号同步、跨账号保护、越权、冲突、名称、字段与受限运行角色。实际跨物理设备和 Windows Alt+Tab 仍需岗位验收。浏览器材料仅来自隔离实例，未上传真实业务数据。

## 联合检查

macOS、Node 24.24.0、临时 PostgreSQL 16.15、本机 Chrome。按 [#237](issue237-next-ledger-focus.md) 设置运行环境。执行 npm run typecheck、npm run lint、npm run build 后按 ops/junto-next/build.sh 的 Next 构建参数重建前端，运行以下专项。另执行 npm test、npm run test:release-baseline、npm run check:release-baseline -- --base-sha 5fddc5b44d9dc492daf1885da13fc5c83b236930。各套件范围有重叠。

```sh
WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=1 server/integration/{next-follow-up.integration.test.mjs,direct-freight-ui.integration.test.mjs,migration-activation.integration.test.ts,ainuoke-storage-v2.integration.test.ts,direct-freight.test.mjs,next-direct.integration.test.ts,next-tracking.integration.test.mjs,follow-up.test.mjs,follow-page.test.mjs,personal-order-groups.integration.test.mjs,material-field-groups.integration.test.mjs,next-field-groups.integration.test.mjs,next-personal-groups.integration.test.mjs,next-group-scope.integration.test.mjs,next-factory-style-ui.integration.test.mjs,gps-ui.integration.test.mjs,next-ledger-loading-ui.integration.test.mjs,next-source-boundaries-ui.integration.test.mjs}
```

结果和完整版本回链 [#239](https://github.com/clearisok/zhixu-erp/issues/239)。[整批登记验收](issue238-batch-arrivals.md)和[切窗对照](issue237-next-ledger-focus.md)分别记录。

联合检查中类型、ESLint、两种构建及 66 项专项均通过，无跳过。两页恢复焦点后仅观察到当前登录账号及权限请求，原表格仍连接。生产数据、部署、跨物理设备及岗位验收不在上述结论中。
