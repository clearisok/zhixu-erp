# Next 经销报价 v3.4 · 一份合同匹配多个价格版本

2026-12-29 北京时间 · [用户决定](https://github.com/clearisok/zhixu-erp/issues/275#issuecomment-8172527269) · [前序整单勾选](revision-orders.md) · [草稿 PR #276](https://github.com/clearisok/zhixu-erp/pull/276)

用户确认「整单勾选跟进，按颜色分别继承方案，允许在订单匹配时逐色改选」。对应 D-145、D275-V3.4。一个合同只勾选一次，所有颜色跟进同一份报价修订。不同颜色可以对应不同价格版本。改版不自动换价。

## 操作与核对

| 模拟合同 DEMO-150 | 件数 | 价格方案 | 成交单价 | 金额 |
| --- | ---: | --- | ---: | ---: |
| 粉色 | 1,000 | 素色 | ¥31.00 | ¥31,000.00 |
| 藏青×奶白 | 500 | 彩条 | ¥36.00 | ¥18,000.00 |
| 合计 | 1,500 | | | ¥49,000.00 |

1. 在未定价合同 DEMO-150-B 点「维护来源」，选择 TS-150。[逐色匹配](verification-colors/color-match.png)和[手机匹配](verification-colors/color-match-mobile.png)中各选一次，也可批量应用后单独改一行。[预览](verification-colors/color-preview.png)核对逐色金额与总额，填写维护说明后确认。
2. 在 TS-150「更新报价版本」中查看[整单选择](verification-colors/color-follow.png)和[手机选择](verification-colors/color-follow-mobile.png)。默认全选，取消一份合同。勾选合同的两行一起跟进，各自保留方案。未勾选合同留在原版。
3. 在[关联订单](verification-colors/color-linked.png)点「更换报价依据」，选择同款报价。核对[继承结果](verification-colors/color-inherited.png)。新方案待确认时保留原成交。首次匹配时如有方案待确认，可暂存选择，不产生实际成交。

## 实现边界

按稳定颜色标识与方案标识匹配，禁止用名称、单价或列表顺序猜测。报价版本选择时逐色数量参与提交复核，只有一个已确认方案也不在多方案合同中默认套用。改配时用户手选覆盖继承值，原成交变动仍由预览、权限和正式采用校验保护。无新增数据库结构，未改既有种子。演示和自动化仅使用独立合成数据。

## 工程验证

2026-12-29，分支 `chore/quote-preview-design-275` 从干净的 `36d7268fe069243da869a4ee7cbd6620fea12fc1` 继续，功能提交 `c440705f5a3926ecadca55c4f8873d8d9da99e1c`。类型检查、服务端构建、lint、普通与 Next 前端构建通过。独立 PostgreSQL 47 项、Next 浏览器 11 项、订单来源与成交浏览器 24 项、单元测试 1,153 项和发布基线测试 192 项通过。旧版来源入口回归改为核验编辑器的创建来源、已保存的报价编号及准确的关联合同，替代已移除的草稿提示断言。本机模拟数据验证，待人工验收。
