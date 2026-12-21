# 艾诺科 ERP 数据请求指南

2026-12-21 · WeaveOps 只读接入调研 · 业务、IT 与开发共用

**先用一张销售合同串起三张表。** 用 `6086103` 确认合同，用 `6087105` 核对颜色和尺码，用 `6087051` 追踪面辅料从申购到出库的各笔单据。若只想回答“这单料买了多少、入库多少、发出去多少”，优先核对第三张表的明细行和单位。成衣出货、货款申请各有独立报表，另行核对。

**证据范围**　用户提供的站点与仓库客户端的默认主机、端口相符。以下结论来自 WeaveOps 的请求代码、字段映射、历史只读核验及本次离线测试。Safari 本次未获工具访问权限，未取得今天的报表响应，当前账号可见菜单、数据范围、接口版本及生产同步状态均待复核。本文没有使用当前账号登录、导出业务数据、启动同步或写库。

## 1　按工作问题选数据

| 工作问题 | 首选来源 | 在 WeaveOps 中的用途与边界 |
|---|---|---|
| 客户下了多少，何时交货？ | 销售合同 + 分色分码 | 用合同总数核对颜色数量，尺码按原顺序展开。缺颜色时保留主合同 |
| 报价成本是否偏低？ | 物料采购价、币种、规格、供应商 | 给历史采购价做参考。报价版本、利润、成交价继续由 WeaveOps 管理 |
| 哪些料没买齐，哪些已入库？ | 面辅料申购统计-IT + 对应采购、入库单位表 | 逐需求展示采购与收发。仅在单位、分配、供料责任和需求版本明确时计算差额 |
| 能否开裁，哪个组能按时交货？ | 交期、分色数量、物料收发 | 可作为排单条件。产线、日产能、在制、实际完工仍需生产记录 |
| 发给工厂的料到了吗？成衣发了吗？ | 物料出运、出库与成衣出货登记分开 | 出运单可作物流节点。到厂签收、在途位置、车辆轨迹须另有凭证或 Cargo-GPS 数据 |
| 供应商申请了多少钱，是否已付？ | 面辅料货款申请明细 | 可查看申请、应付和开票线索。实付、银行流水、客户回款、正式关账需其他依据 |

### 一张订单的查询顺序

1. 从当前授权账号的合同目录取 `BillNo`，同时保留来源 `id`、工厂款号 `InsideOrderNo`、状态及日期。目录包含什么取决于账号权限。
2. 用销售合同号查颜色和物料。颜色行读 `BillNo`，物料行读 `ExpContractNo`。跨报表关联先统一全半角、空白和大小写，再精确比对，保留原值。款号可能改动，不单凭款号、品牌、数量合单。
3. 物料明细中出现采购或入库明细 ID 时，再按该行的工厂款号和面料／辅料类型查单位。旧款号也要保留。没有对应引用就跳过补查。
4. 独立核对有权限的成衣出货和货款申请。查询结果先作为来源快照，沿用原有订单接纳、来源绑定和权限校验。目录出现合同不会自动建单。
5. 在 WeaveOps 内部用已绑定的订单 UUID 读数据。来源变更、合同消失或账号视野变化应先核实，保留旧快照和本地排单、报价、关账记录。

## 2　报表清单与过滤条件

共 **11 个不同报表 ID**。同一张销售合同表支持两种查询。下表按仓库中可定位的固定请求列出，未枚举站点其他功能。字段名大小写和 `[内层]` 均按代码保留。

| 报表 | 业务数据 | 查询字段与比较 | flowName | 使用条件 |
|---|---|---|---|---|
| 6086103 | 销售合同目录 | 空条件列表 | 省略 | 当前账号可见的合同主表，需验证完整分页 |
| 6086103 | 旧合同详情 | `InsideOrderNo contains` | `[内层]` | 按工厂款号查候选，同款多合同需分开 |
| 6087105 | 成衣分色分码明细 | `BillNo contains` | `[内层]` | 正式颜色来源，只取精确合同命中行 |
| 6087051 | 面辅料申购统计-IT | `ExpContractNo contains` | `[内层]` | 合同级联合明细。若夹带其他合同，整批停用，停止补查 |
| 6086405 | 面料采购单位 | `InsideOrderNo contains` | `[内层]` | 有面料采购明细引用时补查 |
| 6086408 | 辅料采购单位 | `InsideOrderNo contains` | `[内层]` | 有辅料采购明细引用时补查 |
| 6086875 | 面料入库单位 | `InsideOrderNo contains` | `[内层]` | 有面料入库明细引用时补查 |
| 6086354 | 辅料入库单位 | `InsideOrderNo is` | `[内层]` | 有辅料入库明细引用时补查 |
| 6086979 | 成衣出货登记 | `ExpContractNo is` | `[内层]` | 单独授权、独立校验，现有采集限完整首页 |
| 6086941 | 面辅料货款申请明细 | `ExpContractNo is` | 省略 | 逐合同独立目标，需核对币种、单位与快照 |
| 6087050 | 面辅料申购统计 | `insideorderno is` | `[内层]` | 旧路径按工厂款号，仍需核对合同归属 |
| 6086997 | 销售合同颜色尺码明细 | `InsideOrderNo is` | 省略 | 历史核对，正式颜色使用 6087105 |

**配置差异**　当前基线的服务端只有在 `catalog-contracts` 或 `bound-materials` 模式明确选择 `materialReport: "6087051"` 时才走合同物料表。省略该项沿用 6087050。两表不可直接拼接求和。6086979 和 6086941 有各自的采集与读取条件，开启物料同步不代表同时开启了这两项。

## 3　如何请求

| 项目 | 已有客户端行为 |
|---|---|
| 用户给出的业务入口 | `http://61.164.81.194:9043/kaijin/main.html`，用于人工查看 |
| 登录 | `GET /kaijin/system/user/loginsys2`，由专用客户端处理。检查业务成功标记和有效会话，不能只检查 HTTP 200 |
| 报表 | 同一站点下的 `POST /kaijin/report/report/getReportObjAndData`，传 JSON，请求类型为 `application/json;charset=utf-8` |
| 所属系统 | `6080183` 是系统编号。请求体中的三个报表编号均使用同一目标报表 ID |
| 会话 | 客户端在内存中处理鉴权和系统上下文。Safari 的登录不会自动变成服务端账号。不要复制浏览器会话、分享完整请求头或把口令放进脚本 |

用户提供的入口使用 HTTP，已有登录实现还会将参数放入 GET 查询串。正式接入前，应与 IT 核实可用的受保护链路、最小只读权限和并发席位。禁止把含登录参数的 URL、完整网络记录或原始响应写入工单和日志。遇到“已达到可用的用户数”时停止，避免顶掉正在办公的会话。

### 例子　按虚构销售合同号查询 6087051 的第一页

以下为仓库构造器生成的请求体，示例合同号 `DEMO-0001`。仅展示报表查询，不包含任何身份信息。

```json
{
  "reportId": 6087051,
  "sqlCdtn": {
    "targetId": 6087051,
    "entId": 6087051,
    "currentPage": 1,
    "pageIndex": 1,
    "pageSize": 50,
    "targetType": 1,
    "conditionList": [
      {
        "conditionRelation": "and",
        "cuHaiType": 0,
        "dbTableName": "",
        "fieldName": "ExpContractNo",
        "compareType": "contains",
        "dataType": "varchar",
        "dataTypeId": 2,
        "valueType": 1,
        "dealWithType": 0,
        "compareValue": "DEMO-0001",
        "flowName": "[内层]"
      }
    ],
    "sqlParamList": [],
    "orderFieldList": []
  },
  "isFirstTime": true,
  "isIniPage": false
}
```

在仓库根目录用 Python 3.11 或更新版本离线复现。代码只组装请求，不发送网络请求。换用目录时使用 `order_discovery` 和空字典，分色分码使用 `garment_color_size_details` 和同一销售合同号。

```python
import json
import sys
sys.path.insert(0, "tools/ainuoke-bridge")
from ainuoke_bridge.contracts import build_report_request, resolve_report

body = build_report_request(
    resolve_report("material_contract_statistics"),
    page=1, page_size=50,
    query_context={"salesContractNo": "DEMO-0001"},
)
print(json.dumps(body, ensure_ascii=False, indent=2))
```

### 怎样读响应，避免漏页

1. 先区分登录失效、上游业务失败、响应结构改变和真正的空结果。通用报表要求 `reObj.isOk === true`。
2. 外层 JSON 的 `dataList` 是一段 JSON 字符串，需再解析一次，取其中的 `rows` 数组。总行数优先取外层 `dataCount`，缺失时取内层 `total`。业务金额保留精确十进制。不要用页面顶部业务合计代替逐笔核算。
3. 通用目录及物料路径在本文基线中每页 50 行，页码从 1 开始，`currentPage` 和 `pageIndex` 同步递增。例如总数 121 应返回 50、50、21 行。检查页码、每页数量、总数、重复页和合同归属。上游可能回传分页元数据 0/0，按对应客户端的已验证规则处理，不能据此判定零行。
4. 采集目录和明细时按原流程比对前后目录。缺页、总数变化、混单、内容冲突都不能发布为完整数据。保留上一次成功结果并标记时间和失败原因。确认空结果也只说明该账号、该条件、该时点的可见范围。
5. 财务路径为每页 100 行、最多 2 页、完整两遍。现有成衣出货采集只接受同一合同完整首页两遍、每遍至多 100 行，分页元数据仅接受 1/100 或成对 0/0。超过限制标为不完整，不能截取前 100 行当全量。

[同步可靠性议题 #193](https://github.com/clearisok/zhixu-erp/issues/193) 提出 500 行目标。本文记录的是所核对分支的实际请求，未把该目标当作现网设置。

## 4　重点字段与核算陷阱

### 合同、颜色和尺码

| 来源 | 建议保留的原字段 | 核对方式 |
|---|---|---|
| 6086103 | `id`、`BillNo`、`InsideOrderNo`、`GoodsDesc`、`Brand`、`CustomerName`、`Num`、`ContractDate`、`DeliveryDate`、`Status` | 合同号为空或规范化后重复，先查明原因。合同总量和交期保留来源原值 |
| 6087105 | `BillNo`、`insideorderno`、`GoodsNo`、`CustomerOrderNo`、`CnColor`、`SizeNum`、`DeliveryDate` | 一个合同可有多行，按行核对颜色数量。上游 id 不足以唯一识别颜色行，保留整行指纹 |
| 6087105 尺码 | `SizeRule`、`Size1` 至 `Size26` | 例如规则为 M,S,L 时，Size1 对应 M。按原顺序映射，缺格不补零，合计不符标记复核 |

### 6087051 一张表还原五类记录

需求与四类交易可能在同一行同时出现。**先按合同分组，再按物料类型、节点和节点自己的明细 ID 去重。** 主单可包含多笔明细，不能只按单号或物料编码合并。

| 记录 | 明细标识 | 数量 | 单据及其他常用字段 |
|---|---|---|---|
| 需求 | `id` | `TotalNum` | `ExpContractNo`、`insideorderno`、`lx`、`GoodsNo`、`CnName`、`CnColor`、`CnComposition`、`SupplyType` |
| 采购 | `cgmxid` | `cgnum` | `cgid`、`cgdh`、`cgrq`、`cgjq`、`SupplierName`、`cgprice`、`goodsamount`、`CurrencyName` |
| 入库 | `rkmxid` | `rknum` | `rkid`、`rkdh`、`rkrq` |
| 物料出运 | `cymxid` | `CYNum` | `cyid`、`cydh`、`cyrq`、`TransType` |
| 出库 | `ckmxid` | `OutStoreNum` | `ckid`、`ckdh`、`ckrq` |

**虚构例子**　同一需求 D1 对应一笔采购 P1，分两次入库。原始报表可能这样展开。

| 需求 | 需求原数 | 采购明细 | 采购数 | 入库明细 | 入库数 |
|---|---:|---|---:|---|---:|
| D1 | 100 | P1 | 100 米 | R1 | 60 米 |
| D1 | 100 | P1 | 100 米 | R2 | 40 米 |

结果是 1 条需求、1 笔采购 100 米、2 笔入库合计 100 米。直接按报表行相加会把采购算成 200 米。若需求单位尚未证实，仍显示“需求 100 · 单位待核”，不能宣布齐套。

- **同 ID 内容冲突**　保留异常并停止发布。不同 ID 即使数量相同，也保留为不同交易。同一流水被多条需求引用时只计一次，逐需求分配待核对。
- **单位核对**　采购表用 `id / PurContractID / PurContractNo / OrderNum` 对应采购明细、主单、单号、数量。面料入库用 `id / MainID / FInStoreNo / Num`，辅料入库用 `id / MainID / BillNo / Num`。核对合同、物料类型和时间范围后才采用对应行的 `QtyUnit`。辅料入库缺 MainID 时，沿用原适配器对采购合同号、工厂款号、采购品名、规格和颜色的额外校验。
- **单位不跨环节推断**　6087050 既有 `QtyUnit` 规则不能套到 6087051。采购、入库的单位不能自动补给需求、出运或出库。无单位的数据逐笔显示，避免混合米、千克和个。
- **供料与版本**　自购、厂供、未知分开。仅明确自购且口径可比时计算采购差额。旧申购与修订申购关系不明时保留两条待核实。理论用量、实际采购、入库、出运与出库分别统计，后两者不能相加充当消耗量。

### 成衣出货和财务

- **6086979**　保留 `ExpContractNo`、`billno`、`FDate`、`CnColor`、`Num`、`QtyUnit`、`factory`、`createTime` 等来源字段。核对颜色与合同。跨次明细身份、冲销关系、日期语义确认前，按批次查看，不累加多次快照。
- **6086941**　`ExpContractNo` 是销售合同号，`BillNo` 在这里是申请单号。保留 `PurContractNo`、`SupplierName`、`Status`、`Num`、`OutStoreNum`、`bgNum`、`kpNum`、`cgGoodsAmount`、`PayAmount`、`GoodsAmount`。其中 `OutStoreNum` 表示本次申请分摊的出运数量，与物料表出库数量含义不同。应付、本次申请和实付分开。币种未知不换算，不按同名物料自动分摊，不重复累加分批申请里的采购量。

## 5　WeaveOps 已有读取入口

推荐链路为 **艾诺科固定报表 → 服务端采集与校验 → 按合同保存来源快照 → 按订单读取**。已有快照可用时，先核对其采集时间和状态，减少重复登录及查询。下列均为 WeaveOps 自己的 GET 路径，调用时使用本地订单 UUID，不能把这些路径拼到艾诺科站点后面。

| 读取路径 | 内容 |
|---|---|
| `/api/v1/sales-orders/:uuid` | 正式订单详情 |
| `/api/v1/sales-orders/:uuid/material-progress` | 物料需求、采购、收发及核对状态 |
| `/api/v1/sales-orders/:uuid/garment-shipments` | 当前成衣出货快照，另有历史查询 |
| `/api/v1/sales-orders/:uuid/payment-requests` | 当前合同货款申请快照 |

这些路由需要相应权限、可信会话和可用数据。成衣出货、货款申请各有独立开关和来源目标。读取权限不足、目标未启用、快照过期与真实零行分别处理。当前未验证本机 Next 演示版连接了真实来源。

## 6　现场复核清单

建议先选一个已知有分批入库的合同，在当前账号可见的报表里逐项核对。无需退出 Safari、重登账号或提供密码。

- [ ] 记录查询时间、报表名称、筛选字段和用代号表示的合同。核对合同数量、交期、颜色数量和尺码顺序。
- [ ] 在“面辅料申购统计-IT”按销售合同号查询。检查是否混入相似合同号，核对一笔采购分批入库后是否在上表重复展开。
- [ ] 对照采购、入库单的明细 ID、单号、数量及单位，分别核查物料出运和出库。区分业务界面能看到的字段与接口实际返回的字段。
- [ ] 若有权限，分别核对一笔成衣出货、一笔货款申请。未看到菜单先核对账号权限，不将其记为没有数据。
- [ ] 如需核实协议，仅记录一次正常报表查询的路径、报表 ID、过滤字段、比较方式、页码、行数和返回列名。不要分享登录请求、请求头、原始 HAR、业务行或身份信息。
- [ ] 用下表记录差异。若发现更新后的路径、字段或分页格式，先修正映射并用脱敏样本测试，再确定是否接入。

| 复核时间 | 合同代号 | 报表 ID | 过滤字段 | 页数／总行数 | 去重后笔数及单位 | 差异 |
|---|---|---|---|---|---|---|
| 待现场确认 | — | — | — | — | — | — |

## 7　证据和复现入口

**历史真实记录**　以下数字仅用于说明曾经核对过什么，不能代表今天的订单数或权限范围。

| 已有记录 | 可支持的结论 |
|---|---|
| [报表协议](features/AINUOKE_API_SYNC.md) · [合同及分色验证](features/AINUOKE_GARMENT_COLOR_SIZE_SOURCE.md) | 过去曾核对同一站点和报表路径。一次前后目录各 511 张，分色查询 511 次成功 |
| [物料实核记录](tasks/active/ainuoke-material-closure-2026-11-06.md) | 2026-11-06 一个样本有 38 行联合明细，识别出 20 笔采购、6 笔入库、5 笔出运、5 笔出库。当时的厂供筛选已调整 |
| [成衣首页兼容](features/SERVER_GARMENT_FIRST_PAGE_COMPATIBILITY.md) | 历史样本确有 16 行、分页元数据 0/0，解释了为何需要比对实际请求 |
| [货款申请核验](features/AINUOKE_PAYMENT_REQUESTS.md) | 2026-10-16 两个指定合同分别 12、9 行，两遍一致。仅证明当时两个合同的筛选结果 |

**代码核对**　基线为 `ab855176ee8721ed7e3e049a69850866b9be9269`。本次仅在离线及本机回环环境核对 89 项客户端、请求、物料、出货和财务测试，未发起真实业务采集。

| 核对项 | 仓库位置 |
|---|---|
| 请求、解析、报表字典 | [客户端 81–207 行](../tools/ainuoke-bridge/ainuoke_bridge/ainuoke_client.py#L81) · [固定报表定义](../tools/ainuoke-bridge/ainuoke_bridge/contracts.py#L37) · [请求构造器](../tools/ainuoke-bridge/ainuoke_bridge/contracts.py#L166) · [服务端补查](../tools/ainuoke-bridge/ainuoke_bridge/server_source.py#L338) |
| 合同与物料 | [合同字段](../features/ainuoke-api/source/ainuoke-order-discovery-adapter.ts#L19) · [物料字段](../features/style-progress/source/ainuoke-material-api-adapter.ts#L32) · [流水与单位匹配](../features/style-progress/source/ainuoke-it-material-adapter.ts#L13) · [现行物料规则](features/AINUOKE_IT_MATERIAL_SOURCE.md) |
| 独立报表 | [成衣筛选](../tools/ainuoke-bridge/ainuoke_bridge/garment_report_screening.py#L12) · [成衣字段](../server/ainuoke-source/garment-shipment-observations.ts) · [货款筛选](../tools/ainuoke-bridge/ainuoke_bridge/payment_request_contract_probe.py#L23) · [货款字段](../features/ainuoke-payment-requests/model.ts) |
| 读取和存储 | [订单接口](../server/app.ts#L478) · [目录与物料指针](../database/migrations/0053_ainuoke_catalog_followup.sql) · [货款快照](../database/migrations/0025_ainuoke_payment_snapshots.sql) · [报表审计清单](features/AINUOKE_SYNC_AUDIT.md) |
| 测试与故障处理 | [请求测试](../tools/ainuoke-bridge/tests/test_contracts.py) · [解析测试](../tools/ainuoke-bridge/tests/test_client.py) · [登录诊断](features/AINUOKE_LOGIN_DIAGNOSTICS.md) |

## 8　现有 11 张报表以外的线索

### 核算分析 6087038　待当前账号复核

[2026-11-13 业务复审](tasks/active/sync-audit-staging-delivery-2026-11-13.md#L13)记录了一项有价值的历史观察。公司 IT 确认销售合同的 `hsid` 表示结算单 ID，有一个样本中它与核算分析表的行 `id` 相同。[同步审计说明](features/AINUOKE_SYNC_AUDIT.md#L93)还记录了同一合同身份保持不变时，`hsid` 可能变化。现有系统保留此字段，但未据此确认实际结算金额。

**当前证据只支持把它列作候选。** 本轮 Chrome 尚未连接，未现场核实该账号是否能看到报表、实际查询条件、字段和行权限。不能直接复制其他报表的筛选方式。另一个在旧记录里出现的 `6083578` 是[货款申请的数据表编号](tasks/active/evidence/ainuoke-payment-request-probe/real-first-page-2026-10-15.md#L12)，不计为新增报表。

| 后续核对 | 需要区分的情况 | 对 WeaveOps 的影响 |
|---|---|---|
| 关联关系 | 用已知有结算记录的合同和未结算合同对照，核对销售合同号、结算单 ID 和明细行 ID 是否确实可见 | 若页面只展示业务单号，先按单号人工复核，保留 ID 关系未验证的结论 |
| 多次核算 | 只查看已有的分批、重算或撤销案例，核对同一合同多行是多个版本还是多笔费用 | 保留历史，避免累计多版金额或覆盖原始订单 |
| 金额定义 | 确认报表是否提供销售收入、材料成本、加工费、运费、币种、汇率、含税口径及核算日期 | 只有口径、期间、币种和归属一致时才比较报价毛利与核算结果 |
| 业务状态 | 分清已生成核算单、已审核、已结算与银行实际收付 | 即使关联成立，也不据此自动关账或标记实付 |

后续查找其他报表时，将“菜单可见”“查询返回有效明细”“请求字段和分页已复核”分开记录。优先查看实际库存与退料、生产进度与质检、装箱与报关、应收与收款等业务是否有独立数据来源。这些是调查方向，尚未证明当前系统具备相关报表。
