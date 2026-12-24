# 艾诺科 ERP 数据请求指南

2026-12-21 · WeaveOps 只读接入调研 · 业务、IT 与开发共用

**先用一张销售合同串起三张表。** 用 `6086103` 确认合同，用 `6087105` 核对颜色和尺码，用 `6087051` 追踪面辅料从申购到出库的各笔单据。若只想回答“这单料买了多少、入库多少、发出去多少”，优先核对第三张表的明细行和单位。成衣出货、货款申请各有独立报表，另行核对。

**证据范围**　第 2–5 节说明仓库已有的 11 张报表与读取逻辑。第 8–12 节列出 **33 张补充调研报表**，其中 32 张见到明细，1 张在当前条件下返回空集。2026-12-21 现场另查的 6087038 已由用户确认弃用，仅在文末保留历史记录。跟单与生产看第 9 节，采购与库存看第 10 节，出运与报关看第 11 节，收付款看第 12 节。现场有返回不代表已接入 WeaveOps。未修改 ERP 数据、导出原始业务行、保存登录凭据或启动同步。

## 1　按工作问题选数据

下表以已有读取能力为起点。现场查采购履约可再看 6086303、6086272，查面料结存看 6086914，查跟单看 6087047，查报关从 6087119 开始，查费用支付从 6086859 反查 6086204。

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

仓库固定请求含 Next 专用申购核对在内共 **13 个不同报表 ID**。同一张销售合同表支持两种查询。下表按仓库中可定位的固定请求列出，新增现场报表另列于第 8 节以后。字段名大小写和 `[内层]` 均按代码保留。

| 报表 | 业务数据 | 查询字段与比较 | flowName | 使用条件 |
|---|---|---|---|---|
| 6086103 | 销售合同目录 | 空条件列表 | 省略 | 当前账号可见的合同主表，需验证完整分页 |
| 6086103 | 旧合同详情 | `InsideOrderNo contains` | `[内层]` | 按工厂款号查候选，同款多合同需分开 |
| 6087105 | 成衣分色分码明细 | `BillNo contains` | `[内层]` | 正式颜色来源，只取精确合同命中行 |
| 6087051 | 面辅料申购统计-IT | `ExpContractNo contains` | `[内层]` | 合同级联合明细。若夹带其他合同，整批停用，停止补查 |
| 6086257 | 面料申购需求 | `ExpContractNo is` | `[内层]` | 仅 Next 独立物料任务，全部状态视图 5，需求单位及面料厂供备注 |
| 6086259 | 辅料申购需求 | `ExpContractNo is` | `[内层]` | 仅 Next 独立物料任务，全部状态视图 4，核对辅料需求单位 |
| 6086405 | 面料采购单位 | `InsideOrderNo contains` | `[内层]` | 有面料采购明细引用时补查 |
| 6086408 | 辅料采购单位 | `InsideOrderNo contains` | `[内层]` | 有辅料采购明细引用时补查 |
| 6086875 | 面料入库单位 | `InsideOrderNo contains` | `[内层]` | 有面料入库明细引用时补查 |
| 6086354 | 辅料入库单位 | `InsideOrderNo is` | `[内层]` | 有辅料入库明细引用时补查 |
| 6086979 | 成衣出货登记 | `ExpContractNo is` | `[内层]` | 单独授权、独立校验，现有采集限完整首页 |
| 6086941 | 面辅料货款申请明细 | `ExpContractNo is` | 省略 | 逐合同独立目标，需核对币种、单位与快照 |
| 6087050 | 面辅料申购统计 | `insideorderno is` | `[内层]` | 旧路径按工厂款号，仍需核对合同归属 |
| 6086997 | 销售合同颜色尺码明细 | `InsideOrderNo is` | 省略 | 历史核对，正式颜色使用 6087105 |

**配置差异**　当前基线的服务端只有在 `catalog-contracts` 或 `bound-materials` 模式明确选择 `materialReport: "6087051"` 时才走合同物料表。省略该项沿用 6087050。两表不可直接拼接求和。6086979 和 6086941 有各自的采集与读取条件，开启物料同步不代表同时开启了这两项。

Next 的[申购核对](features/AINUOKE_IT_MATERIAL_SOURCE.md)只对当次已通过 6087051 核验的单合同和已有物料类型补读。两次读取须完整、稳定。需求单位不填入采购或入库。厂供的未采购量不能作为催料依据，备注只能提示核料或滚条预留，不能确定是否追加用量。

## 3　如何请求

| 项目 | 已有客户端行为 |
|---|---|
| 用户给出的业务入口 | `http://61.164.81.194:9043/kaijin/main.html`，用于人工查看 |
| 登录 | `GET /kaijin/system/user/loginsys2`，由专用客户端处理。检查业务成功标记和有效会话，不能只检查 HTTP 200 |
| 报表 | 同一站点下的 `POST /kaijin/report/report/getReportObjAndData`，传 JSON，请求类型为 `application/json;charset=utf-8` |
| 所属系统 | `6080183` 是系统编号。请求体中的三个报表编号均使用同一目标报表 ID |
| 会话 | 客户端在内存中处理鉴权和系统上下文。浏览器的登录不会自动变成服务端账号。不要复制浏览器会话、分享完整请求头或把口令放进脚本 |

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

## 6　原 11 张报表的完整复核清单

以下是后续全链路核对模板。本次新增报表的现场结果见第 8–12 节。建议先选一个已知有分批入库的合同，在当前账号可见的报表里逐项核对。沿用已登录的业务会话，无需提供密码。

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

**代码核对**　基线为 `ab855176ee8721ed7e3e049a69850866b9be9269`。初版在离线及本机回环环境核对了 89 项客户端、请求、物料、出货和财务测试。下文的 Chrome 业务查询独立于上述测试。

| 核对项 | 仓库位置 |
|---|---|
| 请求、解析、报表字典 | [客户端 81–207 行](../tools/ainuoke-bridge/ainuoke_bridge/ainuoke_client.py#L81) · [固定报表定义](../tools/ainuoke-bridge/ainuoke_bridge/contracts.py#L37) · [请求构造器](../tools/ainuoke-bridge/ainuoke_bridge/contracts.py#L166) · [服务端补查](../tools/ainuoke-bridge/ainuoke_bridge/server_source.py#L338) |
| 合同与物料 | [合同字段](../features/ainuoke-api/source/ainuoke-order-discovery-adapter.ts#L19) · [物料字段](../features/style-progress/source/ainuoke-material-api-adapter.ts#L32) · [流水与单位匹配](../features/style-progress/source/ainuoke-it-material-adapter.ts#L13) · [现行物料规则](features/AINUOKE_IT_MATERIAL_SOURCE.md) |
| 独立报表 | [成衣筛选](../tools/ainuoke-bridge/ainuoke_bridge/garment_report_screening.py#L12) · [成衣字段](../server/ainuoke-source/garment-shipment-observations.ts) · [货款筛选](../tools/ainuoke-bridge/ainuoke_bridge/payment_request_contract_probe.py#L23) · [货款字段](../features/ainuoke-payment-requests/model.ts) |
| 读取和存储 | [订单接口](../server/app.ts#L478) · [目录与物料指针](../database/migrations/0053_ainuoke_catalog_followup.sql) · [货款快照](../database/migrations/0025_ainuoke_payment_snapshots.sql) · [报表审计清单](features/AINUOKE_SYNC_AUDIT.md) |
| 测试与故障处理 | [请求测试](../tools/ainuoke-bridge/tests/test_contracts.py) · [解析测试](../tools/ainuoke-bridge/tests/test_client.py) · [登录诊断](features/AINUOKE_LOGIN_DIAGNOSTICS.md) |

## 8　Chrome 现场查询的读法

2026-12-21 19:51–20:05（北京时间），沿用 Chrome 中已登录的 `/kaijin/main2.html`、系统 `6080183`。从销售、采购、面料、辅料、出运、资金菜单打开报表，在查询栏使用已有样本，观察页面自己发出的请求与返回。只记结构和计数，不重放请求，不取登录参数，不保存请求头、HAR 或原始响应。初版 Safari 未能现场核查的限制由本轮 Chrome 观察补充。账号权限、默认条件和数据都可能变化。

**如何读下面四张表**　每行一个原清单之外的报表 ID。全部经 `POST /kaijin/report/report/getReportObjAndData`，请求体为 JSON。表中“首开”依次为本页 `rows.length`、外层 `dataCount`，不是已遍历总量。“筛选”列是另一次实际输入的字段、比较方式和返回行数。输入的主条件均为 `conditionList` 中的 `varchar`、`flowName="[内层]"`，系统追加的条件另列，不能省略。31 张做了输入筛选，29 张命中，2 张为零。另 2 张仅验证首开。字段取样本行实际出现的键，保留大小写，列出业务相关部分。空值可能缺键，表头可见不保证每行有值。

| 操作 | 现场请求与返回 |
|---|---|
| 点菜单打开 | `reportId=R`，`sqlCdtn.entId=R`、`viewId=0`，`isFirstTime=true`、`isIniPage=true`、`reportObj=null`。例如 6086992 的 `conditionList` 为 null，6086984 省略此键。未显式传页码、页长或 `targetId`，不能把首开解释为无业务限制 |
| 输入后查询 | 与第 3 节示例类似，`reportId=sqlCdtn.targetId=sqlCdtn.entId=R`，`targetType=1`、`currentPage=pageIndex=1`，`isFirstTime=true`、`isIniPage=false`。输入对应 `compareValue`。页长 6086761、6087034、6087039 为 10，6087047 为 20，6087088 为 30，6086288、6086902、6086993 为 50，其余实测输入查询为 100 |
| 读结果 | 业务成功以 `reObj.isOk=true` 核对，再解析字符串 `dataList` 取 `rows`。本轮成功首开见外层 `pageIndex/pageSize=0/0`。跟单翻页的内层只有 `rows`，用外层 `dataCount` 对账。不要把 0/0 当作零行，也不要把 HTTP 502 当成业务空集 |
| 复查关联 | `contains` 可能包含相近编号，先比对完整单号，再核对明细 ID、单位和所属合同。下文跨表计数只比较所述样本，未命中可能在其他页。各表打开时间不同，不能由此计算全库覆盖率 |

编号排重时，出运菜单的“成衣出运登记明细表”实测为原有 `6086979`，未另计。[货款申请数据表编号 6083578](tasks/active/evidence/ainuoke-payment-request-probe/real-first-page-2026-10-15.md#L12)也不计作报表 ID。

## 9　跟单与生产

| ID | 模块与报表 | 首开 | 筛选 → 行数 | 实返关键字段 |
|---|---|---:|---|---|
| 6087047 | 销售 · 跟单进度查询 | 20/19925 | `InsideOrderNo contains` → 20 + 7 | `id xsid xshth xshtrq xsjq InsideOrderNo factory cyname cysl CnName PartName cncolor TotalNum SupplyType DStatus cghth cghtrq gys DeliveryDate cgsl rknum rkcysl InStorageNum price GoodsAmount jhprice jhamount` |
| 6087087 | 销售 · 销售合同面料信息 | 100/14184 | `billno contains` → 1 | `id billno GoodsDesc InsideOrderNo CategoryName cnname CnComposition MenFu KeZhong Lost PicNum StyleNum Num Price Color_1…Color_8 DStatus` |
| 6087090 | 销售 · 销售合同辅料信息 | 100/61869 | `InsideOrderNo contains` → 1 | `id billno InsideOrderNo StyleNum cnname CnComposition Lost Num Price Color_1…Color_4 DStatus` |
| 6086024 | 采购 · 外协加工合同 | 100/102 | `GoodsDesc contains` → 1 | `id BillNo Status ContractDate ContractType SupplierShortName GoodsDesc TotalMoney CurrencyName CompanyName` |
| 6086987 | 采购 · 外协加工明细表 | 100/1387 | `GoodsNo contains` → 3 | `id billno status ExpContractNo CustomerOrderNo GoodsNo InsideOrderNo CnColor QtyUnit Price Num GoodsAmount ProceType DeliveryDate CurrencyName SupplierShortName TotalMoney` |

**合同面辅料核对。** 用一个样本的销售合同号查 6087087 得到 1 行，按工厂款号查 6087090 也得到 1 行，回验 `billno` 与销售合同号相符。

**跟单的行粒度。** 首开 20 行仅涉及 5 个销售合同号，20 行的 `xshth + xsid` 均能对上 6086103 的 `BillNo + id`。另用面料库存样本的工厂款号查 6087047，第 1 页 20 行，点第 2 页见两页码参数同步为 2，返回 7 行。两页总数均为 27，合并有 27 个不同 `id`、1 个 `xsid`，22 行有采购合同号，去重后 8 个。入库及计划金额等字段在部分行才出现。成衣数量 `cysl` 不能按物料行累加。

**生产证据的边界。** 6086987 首页 100 行只有 5 个 `billno`，按单号和币种均能匹配 6086024 的 `BillNo + CurrencyName`。合同总额只计主单，明细按工序、颜色和单位核对。外协交期不表示完工。原 6086979 页面另有产前会议、进仓、B 品等列，样本出现 `ppmeetting indate Bgrade Bgradereason factory isClearing outdate`。未验证开裁数、产线逐日完工、返工、独立质检结论或到厂签收。点击“成品”未取得独立报表响应，不能据此断言系统无该功能。

## 10　采购、库存与领料

| ID | 模块与报表 | 首开 | 筛选 → 行数 | 实返关键字段 |
|---|---|---:|---|---|
| 6086029 | 采购 · 面料采购合同 | 100/764 | `BillNo contains` → 1 | `id BillNo ExpContractNo InsideOrderNo ContractDate DeliveryDate SupplierName Status PaymentType TotalMoney CurrencyName ToRMBRate LocalCurrencyAmount Brand` |
| 6086023 | 采购 · 辅料采购合同 | 100/2487 | `BillNo contains` → 1 | `id BillNo ExpContractNo InsideOrderNo ContractDate DeliveryDate SupplierShortName Status PaymentType TotalMoney CurrencyName ToRMBRate LocalCurrencyAmount brand` |
| 6086992 | 采购 · 库存辅料采购合同 | 3/3 | 仅首开 | `id Status BillNo ContractDate SupplierShortName PaymentType TotalMoney CurrencyName LocalCurrencyAmount CompanyName MakerName`，未见销售合同号 |
| 6086881 | 面料 · 逾期未入库 | 100/861 | `StyleNo contains` → 2 | `id ExpContractNo StyleNo PurContractNo ContractDate DeliveryDate DeliveryDays SupplierShortName CnName CnColor QtyUnit Num ReNum UnNum` |
| 6086303 | 面料 · 面料待入库清单 | 100/602 | `InsideOrderNo contains` → 3 | `id ExpContractNo InsideOrderNo PurContractNo GoodsNo CnName CnColor QtyUnit Num ReNum UnNum ableNum DeliveryDate DeliveryDays` |
| 6086272 | 辅料 · 辅料待入库清单 | 100/2672 | `InsideOrderNo_gc contains` → 2 | `id StyleNo InsideOrderNo_gc PurContractNo CnName CnColor ProductSpec StyleSizeRule QtyUnit Num InNum UnInNum ableNum DeliveryDate DiffDate` |
| 6086984 | 辅料 · 客供辅料入库单 | 10/485 | 仅首开 | `id Status BillNo FDate SupplierShortName StyleNo InsideOrderNo CompanyName createTime`，主单无逐料数量依据 |
| 6086914 | 面料 · 面料库存明细查询 | 14/14 | `InsideOrderNo contains` → 1 | `id FInStoreNo FDate FInStoreID InStoreDetailID ExpContractID ExpSourceDetailID PurContractID PurContractDetailID PurContractNo InsideOrderNo CnName CnColor CylinderNo Pattern InstorageRollnum QtyUnit Num num_dyc kcNum kcdycNum TotalNum cgprice cgamount cgamount_bhs result` |
| 6086917 | 辅料 · 辅料库存明细查询 | 0/0 | `StyleNo contains` → 0 | `rows=[]`。界面列有入库单号、销售合同号、采购合同号、区位、入库数、出库数、多余仓数量、库存及单位，**未取得行字段** |
| 6086913 | 面料 · 面料出库明细表 | 100/8445 | `InsideOrderNo contains` → 2 | `id BillNo FDate InStoreNo PurContractNo InsideOrderNo CylinderNo Pattern QtyUnit Num num_dyc TotalNum Status Currencyname cgprice CGAmount CGAmount_bhs result` |
| 6086356 | 辅料 · 辅料出库明细表 | 100/14842 | `StyleNo contains` → 33 | `id MainID BillNo FDate InStoreNo PurContractNo InsideOrderNo StyleSizeRule ProductSpec QtyUnit Num num_dyc TotalNum CKType instorenum CurrencyName cgamount cgamount_bhs` |
| 6086902 | 面料 · 面料领料出运 | 50/971 | `GoodsDesc contains` → 3 | `id Status BillNo FDate GoodsDesc InsideOrderNo OutType CompanyName createTime`，按单据查看 |

**默认范围会改变结果。** 本节所列系统追加项未见 `flowName`。两张待入库清单输入查询均另带 `InStoreStatus is 未入库`。两张出库明细另带 `CKType contains 领料出库(出运)`，不能覆盖所有退料、样衣或其他出库。6086917 用已有辅料出库款号查询时另带 `CompanyName contains`（公司值略），保留原范围，无法证明全公司库存为零。6086914 和 6086913 初次打开均遇 HTTP 502，上表记录随后从菜单重新打开的成功结果。

### 从一行面料库存回查采购和入库

1. 用 6086914 的 `PurContractNo` 查 6086029 的 `BillNo`，返回 1 张采购主单。库存首页有 5 行同时匹配这张单的 `PurContractID + PurContractNo` 与主单的 `id + BillNo`，不能把主单总额乘以 5。
2. 用该库存样本的厂款号查原 6086405，页面实际条件为小写 `insideorderno contains`，返回 1 行。库存的 `PurContractDetailID + PurContractID + PurContractNo + QtyUnit` 对上采购明细的 `id + PurContractID + PurContractNo + QtyUnit`。第 2 节的 `InsideOrderNo` 是仓库构造器拼写，保留两种来源的区别。
3. 同款查原 6086875，`InsideOrderNo contains` 返回 1 行。库存的 `InStoreDetailID + FInStoreID + FInStoreNo + QtyUnit` 对上入库的 `id + MainID + FInStoreNo + QtyUnit`。两张原表现场页长均为 100。第 9 节同款的跟单结果中，1 行可按 `xsid + cghth` 对上库存的 `ExpContractID + PurContractNo`。这只是同一采购合同的线索，未证明逐行一一对应。
4. 辅料另用 6086272 的 `PurContractNo` 反查 6086023，得到 1 张主单，`InsideOrderNo_gc` 与主单 `InsideOrderNo` 相符。客供入库与库存采购分别核对，不强行分配销售合同。

**数量抽核，仅限样本。** 6086303 首页 100 行均见 `Num = ReNum + UnNum`，6086272 首页三字段齐全的 90 行均见 `Num = InNum + UnInNum`。余下 10 行不补零，`ableNum` 单独保留。面、辅料出库各 100 行均见 `TotalNum = Num + num_dyc`，其中多余仓非零各 6、20 行。库存表 6086914 的 14 行均见 `TotalNum = kcNum + kcdycNum`，但后者全为零，尚缺非零样本。不要在含多余仓总数上再次加多余仓，也不要用待入库数或累计入库代替库存。检验结果列 `result` 有值不等于可用量已扣除冻结或不合格品。

## 11　物流、报关和费用

| ID | 模块与报表 | 首开 | 筛选 → 行数 | 实返关键字段 |
|---|---|---:|---|---|
| 6086930 | 出运 · 出运明细查询 | 100/20046 | `InsideOrderNo is` → 9 | `id cyid BillNo InvoiceDate TransType lx InsideOrderNo ExpContractNo purcontractNo cncolor Num qtyunit price goodsamount Port_Start Port_End Country_Start Country_End CartonQty TotalGW totalNW TotalVolume` |
| 6086977 | 出运 · 物料出运明细查询 | 100/20731 | `invoiceNo contains` → 1 | `id invoiceNo InvoiceDate LoadDate BillNo rkid rkbillno PurContractNo ExpContractNo InsideOrderNo TransType zgNo CartonNo QtyUnit Num num_dyc TotalNum GWQty Status` |
| 6086993 | 出运 · 物料追踪表 | 50/19059 | `insideorderno is` → 46 | `id AccessID wlzzid insideorderno SupplyType GoodsNo QtyUnit TotalNum ordernum num_sum DiffNum`，以及 `billno1 TransType1 InvoiceDate1 Num1` 和同名后缀 2、3 |
| 6087119 | 出运 · 出运报关匹配 | 100/22425 | `cybillno contains` → 0 | `lx invoiceno itemno source cybillno companyname ckbillno TransType`，首页未见 `id` |
| 6086938 | 出运 · 报关明细查询 | 100/4347 | `InvoiceNo contains` → 1 | `id InvoiceNo InvoiceDate ItemNo HSCode kpName QtyUnit Num BGPrice BGAmount bgQtyUnitnew bgnumnew bgpricenew CartonQty TotalGW TotalNW cwdate` |
| 6087034 | 资金 · 海运费用表 | 10/22 | `ShipMark contains` → 1 | `id Status BillNo ShipMark TotalAmount CompanyName SupplierShortName InvoiceNo fktt zdqs zdjs` |
| 6087039 | 资金 · 空运陆运费用表 | 10/35 | `ShipMark contains` → 1 | `id Status BillNo ShipMark TotalAmount CompanyName SupplierShortName InvoiceNo BHSFee fktt zdqs zdjs` |
| 6087088 | 出运 · 出运费用汇总 | 30/112 | `yyyymm contains` → 9 | `yyyymm cdbm_cdr cdgc cdbz_merged FeeAmount cdfy companyname`，首页未见合同号或行 `id` |

**报关发票号、出运单号、出库单号要分开。** 取 6087119 一行的 `invoiceno`，分别查 6086938 的 `InvoiceNo` 和 6086977 的 `invoiceNo`，各 1 行。前者再匹配 `itemno → ItemNo`，后者再匹配 `ckbillno → BillNo`。申报单位与原单位分列，不按同一项号重复计报关金额。反向拿 6086930 一笔 `BillNo` 查 6087119 的 `cybillno` 得 0 行，本次没有证实该笔出运已匹配报关。

**一张出库单可有多条物料。** 将 6087119 和 6086977 各自首页 100 行相互比较。只按出库单号有 92 条匹配表记录命中，其中 91 条命中多行。加报关发票号后为 86 条命中，其中 85 条仍命中多行。仅据这两键连接会放大金额与数量。核对物料、批次、项号、明细标识和分配关系前，按原表粒度保留。6086993 横向三组是页面所见批次槽位，不能据此断定最多出运三次，或把槽位数再加到 `num_sum` 上。

**费用归属。** `ShipMark` 的页面名称为报关标记号，不能当成报关发票号。6087088 是按年月、承担部门或人员、工厂等展示的费用汇总。尚未验证标记号与单张销售合同的分摊关系，不能再与运输费用单叠加。出运、装船、报关均不能替代签收凭证或实时轨迹。

## 12　财务、对账和收付款

| ID | 资金模块报表 | 首开 | 筛选 → 行数 | 实返关键字段 |
|---|---|---:|---|---|
| 6086761 | 应收对账单 | 10/861 | `BillNo contains` → 1 | `id Status BillNo MakeDate GoodsDesc InsideOrderNo OrderNo CustomerName TotalNum TotalAmount TotalYSAmount` |
| 6086956 | 应收查询 | 100/105 | `GoodsNo contains` → 5 | `id BillNo CreateTime SourceNo InvoiceDate GoodsNo InsideOrderNo OrderNo ExpContractNo CnColor Num Price GoodsAmount FabricAmount AccesAmount SPAmount OtherAmount KPAmount ysamount skType Contractprice` |
| 6086957 | 海外应收查询 | 100/170 | `GoodsNo contains` → 5 | `id BillNo CreateTime SourceNo InvoiceDate GoodsNo InsideOrderNo OrderNo ExpContractNo Num Price GoodsAmount FabricAmount AccesAmount SPAmount OtherAmount KPAmount ysamount CustomerName` |
| 6086288 | 收款单 | 50/777 | `PO contains` → 1 | `id Status BillNo RecDate CustomerShortName StyleNo PO num TotalAmount CurrencyName ToRMBRate LocalCurrencyAmount RecBankBillNo CompanyName` |
| 6086934 | 待应付账款 | 100/1685 | `PurContractNo is` → 2 | `id lx SupplierName InvoiceNo InvoiceDate CYDate ExpContractNo PurContractNo insideorderno OutStoreNum num_dyc QtyUnit Price GoodsAmount bgQtyUnit kpprice kpNum kpamount CurrencyName xzzt` |
| 6086936 | 预付款明细查询 | 100/127 | `PurContractNo contains` → 1 | `id mainid BillNO cwdate fkdate SupplierShortName FType ContractAmount TotalPayMoney ykje ykhje hkdh mflcwdate PurContractNo ExpContractNo insideorderno` |
| 6086204 | 费用付款单 | 100/188 | `BillNo contains` → 1 | `id Status BillNo PaymentDate PayShortName InvoiceNo ExpenseType TotalMoney CurrencyName PaymentType CompanyName cwdate fkdate` |
| 6086859 | 费用单明细统计（响应名“费用付款单明细统计”） | 26/26 | `InsideOrderNo contains` → 1 | `id Status FIEPNo InvoiceDate InvoiceNo PayShortName ExpenseLX fyname GoodsNo InsideOrderNo GoodsAmount hsje totaltax CurrencyName RATE GoodsAmountrmb BillDate SourceNo` |

### 不能忽略的系统条件

输入业务字段后还观察到以下 `conditionList` 项，均未见 `flowName`。复查时保持原视野，勿删除预设或把结果外推到所有状态。

| 报表 | 自动带入的筛选 | 解释限制 |
|---|---|---|
| 6086956、6086957 | `skType contains 未收款` | 是未收款视角。海外样本有此条件，行中未见同名键。两表不可直接相加 |
| 6086288 | `id > 0`，`dataType=int` | 按 PO 查到收款单仍需核销关系，不能按款号或同额认定归属 |
| 6086934 | `DZType contains 未对账`、`xzzt is not 已限制` | 只覆盖该待对账范围，不能当作全部未付余额 |
| 6086859 | 在厂款条件后，四个 `Status is` 依次为草拟、在批、拒绝、退回，关系依次为 `and/or/or/or` | 原样记录顺序，未验证服务端括号语义。不能将该查询解释为已付款清单 |

**应收至收款。** 6086956 的 `BillNo` 是对账单号，`SourceNo` 对应出运单号，`ExpContractNo` 才是销售合同号。两张应收主从表首页的对账单号没有交集，用明细一笔 `BillNo` 定向查 6086761 则命中 1 张主单。分别保留扣费项、对账金额和应收金额。6086288 另有收款日期、币种、汇率和水单号字段，样本未见 `ExpContractNo`。尚缺对账单到收款单的逐笔核销键与汇率方向，不能推算已到账或未收余额。

**应付、预付与费用支付。** 6086934、6086936 和原 6086941 可先按采购合同号及销售合同号找候选，再核对供应商、币种、单位和分摊。预付的申请单号 `BillNO` 注意末尾大写，付款确认、已扣回和未扣回分开。未验证预付款逐笔抵扣货款的关系。费用明细 6086859 首页 26 行有 19 个不同 `FIEPNo`，按 6086204 的 `BillNo` 全部在主单首页命中，另取一号定向查回 1 张主单。主单金额不能逐明细复制累加，费用付款不能直接冲减面辅料货款申请。

### 下一次复核优先项

1. 在原权限内核对有辅料结存、多余仓非零、退料或质检冻结的样本，分别确认库存、可用量和冲销规则。生产还需逐日完工或工序记录。
2. 用已有的多项报关、多次收款和部分预付抵扣单据核对分配、核销与冲销。取得独立凭证前，报表只读展示与正式入账、自动关账保持分离。

以上均为调研证据。没有扩大 Bridge 的固定报表目录、改变同步配置、写入 WeaveOps 业务库或批准后续采集。

## 历史记录　6087038 款式核算分析新（已弃用）

2026-12-21 用户确认该表没有在使用。停止将其作为查询、接入或复核对象，不用它判断成本、毛利、结算或关账状态。实际核算来源尚未确认。

当日 Chrome 共核查 34 个新增 ID，扣除本表后保留 33 个。弃用前的[历史复审](tasks/active/sync-audit-staging-delivery-2026-11-13.md#L13)及现场 10 组 `6086103.hsid` 与核算行 `id` 相符的观察只作留档。样本未返回毛利等金额。原始调研说明见提交 `b1561f5523926e981600892bf776d8c15fe1634b` 第 9 节。销售合同自身的 [`hsid` 审计规则](features/AINUOKE_SYNC_AUDIT.md#L93)保持不变。
