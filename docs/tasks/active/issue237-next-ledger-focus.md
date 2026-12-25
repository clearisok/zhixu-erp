# Next 物料和出运切窗稳定性 · Refs #237

2026-12-25 上海时间。[用户原话与修复 v1](https://github.com/clearisok/zhixu-erp/issues/237)，本次 WeaveOps 会话明确要求解决 Windows Alt+Tab 或点空白后两页跳动。图 1 为艾诺科来源。独立工作树起点为 detached HEAD，fetch 核实 main 184fea93b4f50cb9cbba8198c69c8f2365608ad1，新建 fix/237-next-ledger-focus，起始工作树干净。未授权合并或部署。

## 复现和修复

[来源查询](../../../features/next-desk/gps-client.tsx)原先把获得窗口焦点与主动重试都计入请求标识。概览一旦清空，出运表就被卸载，筛选或详情可随之丢失。物料还会同时读取订单组和当前页。[独立台账](../../../features/next-desk/desk.tsx)现按页面集中检查登录用户与权限，短时间内的恢复可见和焦点事件合并。失效、换号、权限变化或无法核实时停止显示，重试先重新确认会话。

同一查询的五分钟可见轮询不先清空现有数据。查询条件变化仍立即隔离旧结果，取消在途请求。保留原来的业务接口鉴权、订单组版本检查、编辑草稿保护和主动刷新。未改数据库、采集、合同归属、计算、手工登记或全局搜索策略。回退可切回原应用，无需恢复数据。

## 隔离 Chrome 对照

使用 macOS、Node 24.24.0、独立 PostgreSQL 16.15 和合成订单。按 ops/junto-next/build.sh 中的 Next 构建变量编译前端，指定 WEAVEOPS_TEST_PG_BIN、匹配主版本的 WEAVEOPS_TEST_PG_CLIENT_BIN 和 CHROME_PATH 后运行下列脚本。

```sh
node --import tsx --test --test-concurrency=1 server/integration/{next-tracking,next-personal-groups,next-follow-up,direct-freight-ui,gps-ui,next-ledger-loading-ui,next-source-boundaries-ui}.integration.test.mjs
```

[专项脚本](../../../server/integration/next-tracking.integration.test.mjs)在 1440 × 945 向表格外的空白处发送鼠标事件，再分发窗口失焦、可见性变化及聚焦事件。基线出运触发总览请求，物料还观察到两次订单组请求，原表格均失去连接。修复后两页都只读身份与权限，未重读台账，保留原表格节点、输入值和物料横向位置。直接触发真实轮询回调时业务请求正常。出运抽屉在切窗后保持，点刷新能重新读取。撤权隐藏旧数据，换号退出旧编辑器。

上述对照验证浏览器事件链。未单独复现 Windows 点空白导致聚焦的系统条件。岗位验收需使用原设备打开物料全部列，横向滚动后点空白并 Alt+Tab 往返，再在出运页搜索批次并打开详情，核对输入、位置和弹层。未操作线上业务数据。

工程验证通过。类型、ESLint、默认与 Next 前端构建、专项 13 项、npm test 1,108 项、发布自测 192 项和基于本次 main 的发布检查（4 条 V1 路径）均通过，套件范围重叠。
