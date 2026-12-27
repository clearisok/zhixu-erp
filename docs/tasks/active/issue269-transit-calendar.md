# Next 到厂日历与运输时效 · C2 v1

2026-12-27 · [#269](https://github.com/clearisok/zhixu-erp/issues/269) · [既有方案](https://github.com/clearisok/zhixu-erp/issues/230#issuecomment-8095510722) · [用户批准](https://github.com/clearisok/zhixu-erp/issues/269#issuecomment-8116297844)

按用户批准的 C2 v1 开发和提交评审。直采独立出运总表仅加一个默认收起的入口，沿用原表、整批登记和按开工联查。运输时效只用于回顾。保留原权限、C1 四档和历史依据。不包含发布、改库或人工验收。

## 基线与服务端

控制台从核实的 main `08414bba6c56c48f2cafbea77df0ec7e03bc22fa` 创建 `feat/module-269`，首次验证 HEAD 等于基线，工作树干净。原工作区、既有工作树均未改动。

对同一归并与登记投影恢复全体来源成员，检查所有权、出库与归批完整性。合格待到厂票按最终组号返回有效预计日，缺期且无其他错误返回 null，其余不入日历。时效按原始出库日与方式核对，排除预计补录和不确定票。版本绑定账号、可见成员、来源、日期、数量、归并和到厂依据。沿用只读事务及 0073、0076，未扩展登记权限。

`npm run typecheck`、`npm run server:build`、direct-freight、gps-model、start-follow 32 项及 next-start-follow 中 C2 隔离接口 1 项通过。没有访问真实业务数据。
