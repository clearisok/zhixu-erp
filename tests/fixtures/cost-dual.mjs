// Entirely synthetic. Includes two contracts in one factory, split bills,
// a duplicate same-price PO, customer trims and an unexecuted BOM reminder.
export function dualFixture() {
  const data = {
    schema: 2,
    contracts: [],
    purchases: [],
    issues: [],
    freight: [],
    labor: [],
  };
  for (const [index, [status, n, s, price]] of [
    ["生效", 10, 8, "1.1"],
    ["生效", 20, 21, "0.9"],
    ["生效", 6, 0, "2"],
    ["草拟", 4, 5, "3"],
  ].entries()) {
    const id = String(index + 1),
      BillNo = "B" + id,
      InsideOrderNo = "D-" + (index < 2 ? "A" : id);
    const order = {
      id,
      BillNo,
      InsideOrderNo,
      GoodsDesc: "D",
      Num: String(n),
      QtyUnit: "件",
      Status: status,
    };
    const colors = [
      { BillNo, SizeNum: String(n), CustomerOrderNo: "C" + id, CnColor: "蓝" },
    ];
    const shipments = s
      ? [
          {
            id,
            billno: "G" + id,
            ExpContractNo: BillNo,
            insideorderno: InsideOrderNo,
            GoodsNo: "D",
            QtyUnit: "件",
            Num: String(s),
            outdate: "2026-01-01",
          },
        ]
      : [];
    const materials = [];
    const key = {
      insideorderno: InsideOrderNo,
      styleno: "D",
      expcontractno: BillNo,
    };
    for (const [j, [lx, SupplyType, cost, unit]] of [
      ["面料", "自购", "40", "米"],
      ["辅料", "自购", "10", "个"],
      ["辅料", "客供", "5", "张"],
    ].entries()) {
      const ref = id + j,
        cgdh = "P" + ref;
      const m = {
        id: ref,
        ExpContractID: id,
        ExpContractNo: BillNo,
        insideorderno: InsideOrderNo,
        styleno: "D",
        lx,
        SupplyType,
        CnName: "样品" + j,
        Num: "0.5",
        picnum: "0.55",
        QtyUnit: unit,
        cgmxid: ref,
        cgid: id,
        cgdh,
        cgnum: "10",
        cgprice: String(Number(cost) / 10),
        goodsamount: cost,
        CurrencyName: "RMB",
      };
      data.purchases.push({
        ...key,
        id: ref,
        purcontractid: id,
        purcontractno: cgdh,
        category: lx,
        currencyname: "RMB",
        ordernum: "10",
        price: m.cgprice,
        goodsamount: cost,
        qtyunit: unit,
      });
      if (s) {
        Object.assign(m, {
          ckmxid: ref,
          ckdh: "O" + ref,
          rkdh: "R" + ref,
          OutStoreNum: "6",
          ckhdyc: "7",
        });
        data.issues.push({
          ...key,
          category: lx,
          id: j === 0 ? "head" : ref,
          billno: m.ckdh,
          instoreno: m.rkdh,
          purcontractno: cgdh,
          num: "6.00",
          num_dyc: "1",
          totalnum: "7",
          currencyname: "RMB",
          status: "生效",
          qtyunit: unit,
          cktype: j ? "领料出库(出运)" : "领料出库(国内)",
          cgamount: String(Number(cost) * 0.6),
          cgamountdyc: String(Number(cost) * 0.7),
        });
      }
      materials.push(m);
    }
    materials.push({
      id: "remind" + id,
      ExpContractID: id,
      ExpContractNo: BillNo,
      insideorderno: InsideOrderNo,
      styleno: "D",
      lx: "辅料",
      SupplyType: "自购",
      CnName: "海外采购",
    });
    data.contracts.push({ order, colors, materials, shipments });
    data.labor.push({
      ...key,
      id,
      goodsno: "D",
      billno: "L" + id,
      num: String(n),
      price,
      currencyname: "USD",
      qtyunit: "件",
      status: "生效",
      customerorderno: "C" + id,
      cncolor: "蓝",
    });
    data.freight.push(
      {
        ...key,
        id,
        lx: "面料",
        feeamount: "1.234567",
        yfbillno: "F1",
        department: true,
      },
      {
        ...key,
        id,
        lx: "面料",
        feeamount: "0.000006",
        yfbillno: "F2",
        department: false,
      },
    );
  }
  data.labor.push({ ...data.labor[0], id: "10" });
  return data;
}
