# Next 到厂日历与运输时效 · C2 v1

2026-12-27 · [#269](https://github.com/clearisok/zhixu-erp/issues/269) · [既有方案](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8095510722) · [用户批准](https://github.com/clearisok/zhixu-erp/issues/269#issuecomment-8116297844)

按用户批准的 C2 v1 开发和提交评审。直采独立出运总表仅加一个默认收起的入口，沿用原表、整批登记和按开工联查。运输时效只用于回顾。保留原权限、C1 四档和历史依据。不包含发布、改库或人工验收。

## 基线与服务端

控制台从核实的 main `08414bba6c56c48f2cafbea77df0ec7e03bc22fa` 创建 `feat/module-269`，首次验证 HEAD 等于基线，工作树干净。原工作区、既有工作树均未改动。

对同一归并与登记投影恢复全体来源成员，检查所有权、出库与归批完整性。合格待到厂票按最终组号返回有效预计日，缺期且无其他错误返回 null，其余不入日历。时效按原始出库日与方式核对，排除预计补录和不确定票。版本绑定账号、可见成员、来源、日期、数量、归并和到厂依据。沿用只读事务及 0073、0076，未扩展登记权限。

`npm run typecheck`、`npm run server:build`、direct-freight、gps-model、start-follow 32 项及 next-start-follow 中 C2 隔离接口 1 项通过。没有访问真实业务数据。

## 页面验收路径

1. 进入「出运批次」。直采总表默认沿用状态筛选，打开「到厂日历」后显示今天。搜索主号、原号、合同、款号或运输方式，日期数字跟随搜索变化。可用「快陆」检索陆运快线。
2. 「未来 7 天」从快照次日算起。点某一天或在「选日期」中翻月。跨合同整票只计一次，普通票取最晚预计日，已归并票沿用目标日。「无预计」只收录缺少时效依据且其余条件都成立的票。
3. 点票号核对整票，点物料查看分配。按现有权限查看开工或明确确认整票到厂。返回保留日期和分页，成功登记后可以「查看记录」。关闭日历恢复原状态和页码。
4. 「运输时效」需要历史查看权限，独立于日期和搜索。展开某种方式，核对最近十批与全部可见合格票的中位数、批数及样本。只接受同一天、同一方式出库且实际到厂依据一致的整票，零样本显示横线。海运、陆运、快陆、快递参考 18、10、8、4 天，空运仅在有历史样本时另列。保留 C1 四档及原预计日。

## 工程验证

2026-12-27 · 最终代码 `5bf90a924f887cb704c7c31dbd34f74b487edc1f` · [桌面今天](evidence/issue269/c2-today-1440.png) · [320 像素跨年周](evidence/issue269/c2-week-320.png) · [390 像素月历](evidence/issue269/c2-month-390.png) · [时效样本](evidence/issue269/c2-history-1440.png)。均为隔离构建的 Chrome 原图，使用合成合同和测试角色。

- 前序检查点 `b5302792` 为整票范围与只读接口，`2bda57b0` 为界面、D269 及 V2 影响记录，`0302bc92` 绑定发布依据。界面第一轮 18 项导航和批次模型通过。`12600317` 核对触屏、键盘、跨页导出及窄屏，常规测试 1134 项、模型 54 项和隔离联合测试 42 项通过。
- 追加未匹配合同与已匹配合同沿用同一内部编号的用例，旧实现误收入日历。改为仅替换本请求实际登记投影的原始记录，保留完整目录。4 项针对性接口回归通过。归并后整票保留目标预计日，成员变化使旧版本失效。登记与版本冲突返回 409，客户端提示重新核对。超时快照保留可读日期，暂停登记和时效。
- 浏览器覆盖 Enter、触屏、Esc、翻月、跨合同详情、整票登记和样本回查。搜索命中 29 批，未来七天 27 批。从第二页导出并回读 Excel，27 个票号及次序一致，关闭日历恢复原第二页。首次打开日历前后没有时效查询，展开时效新增 1 次查询。
- 本地合成 500 份合同、10000 批，待到厂和有实绩各 5000 批。预热 3 次后取 9 次中位数，整票范围计算 17.32 ms，七天计数和过滤 0.54 ms，含整票核验的历史汇总 18.51 ms。仅测进程内计算，未计数据库、网络与渲染时间。

## 复核记录

最终代码 `5bf90a92` 的远端提交已核实。使用 macOS、Node 24、独立临时 PostgreSQL 和 Chrome，按以下顺序复现。浏览器用例需要独立 Next 构建和本机测试运行时。开启 `WEAVEOPS_DRILL_EVIDENCE=1` 时，Chrome 原图目录见测试输出的 `Isolated evidence`。结果均通过，三个测试组及基线自测均无跳过。

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck`、`npm run lint`、`npm test` | 类型、静态检查通过，1134 项测试通过 |
| `npm run build`、干净提交运行 `sh ops/junto-next/build.sh` | 常规构建、Next 独立构建、服务端编译与版本检查通过 |
| `node --import tsx --test server/integration/{direct-freight,gps-model,start-follow,follow-page,follow-up,next-tracking-index}.test.mjs` | 54 项通过 |
| `node --import tsx --test --test-concurrency=1 server/integration/{direct-freight-ui,next-start-follow,next-ledger-loading-ui,next-ledger-viewport-ui,next-source-boundaries-ui,next-follow-up,gps,next-tracking,personal-order-groups}.integration.test.mjs` | 42 项通过，含 C2 两项、整票登记、归并、开工、账号范围、原台账与浏览器验证 |
| `npm run check:release-baseline -- --base-sha 08414bba6c56c48f2cafbea77df0ec7e03bc22fa` | 9 个 UI 文件均与申报路径一致，13 页、68 项能力 |
| `npm run test:release-baseline` | 192 项通过，已包含在常规测试中 |

[Next 出运批次入口](https://next.weaveops.top/transit) 目前仍是原发布版本。C2 仅有本次隔离构建与截图。未验证 Windows 设备、生产数据规模、真实样本合格率及岗位验收。没有迁移、补录或生产操作。回退时撤下入口和只读投影，保留 0073 与 0076 的原始登记及归并记录。

## 同步 PR #272 · 2026-12-27

[合并、部署及解决冲突的授权](https://github.com/clearisok/zhixu-erp/issues/269#issuecomment-8121683891)。原交付 `19fa692a8d9be9a0072683085c8065f33d2e44c3` 的三项检查已通过。主线推进至 `1eb0870f98e155ef7dcf3185442591c6dcc3a49d`，对应 PR #271 和本轮切换前的正式 Next。保留原版本的核对、授权及限制，当前比较基线采用新主线。

整合四份共享文档、发布清单和出运路由。[原主线状态](../completed/2026-12-27-before-calendar-272/main-CURRENT_STATE.md)和[原 C2 状态](../completed/2026-12-27-before-calendar-272/c2-CURRENT_STATE.md)逐字保留。统一使用主线的整票到厂校验和请求内投影，保留动态齐套的三项查看权限。无唯一生效出运依据、单位数量不符时，整票不进入到厂日历或时效统计。56 项模型验证通过。后续合并、部署和业务验收分开记录在 [#269](https://github.com/clearisok/zhixu-erp/issues/269)。
