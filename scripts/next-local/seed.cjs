/* eslint-disable @typescript-eslint/no-require-imports -- Node CJS bootstrap loads TypeScript through tsx. */
const { resolve } = require("node:path"),
  { randomUUID } = require("node:crypto");
module.exports = async ({ pool, m, storage }) => {
  const model = (name) =>
    require(resolve("features/quote-center/model/" + name + ".ts"));
  const u = (
    await pool.query(
      "select id::text,public_id::text from app_users where username='demo'",
    )
  ).rows[0];
  const actor = {
    internalUserId: u.id,
    userId: u.public_id,
    username: "demo",
    userName: "本地演示",
    permissions: await m("auth/permissions").permissionsForUser(pool, u.id),
  };
  const day = (offset) =>
    new Date(Date.now() + offset * 86400000 + 28800000)
      .toISOString()
      .slice(0, 10);
  const repo = m("quotes/repository").createQuoteRepository(pool);
  const sql = (s, p) => pool.query(s, p);
  const brands = [
    ["青禾", "陈晴"],
    ["澜庭", "林安"],
    ["西棠", "许悦"],
  ];
  for (const [j, [name, person]] of brands.entries()) {
    await sql(
      "insert into quote_master_brands(id,name,normalized_name,default_usd_cny_rate) values ($1,$2,$2,$3)",
      ["brand" + j, name, j === 0 ? 6.7 : 6.5],
    );
    await sql(
      "insert into quote_master_customer_salespeople(id,name,normalized_name,brand_id) values ($1,$2,$2,$3)",
      ["rep" + j, person, "brand" + j],
    );
  }
  await sql(
    `insert into quote_manufacturing_presets(id,name,country,labor_currency,markup_rate,include_freight,freight_amount) values ('kh','柬埔寨制作','柬埔寨','USD',5,true,1),('cn','国内制作','中国','CNY',5,true,1)`,
  );
  await sql(
    `insert into quote_global_settings(singleton_id,default_usd_cny_rate,default_markup_rate,default_labor_currency,default_labor_description,default_manufacturing_preset_id,default_quote_type,default_manufacturing_country) values (1,6.5,5,'USD','车缝与整烫','kh','distribution','柬埔寨')`,
  );
  await sql(
    "insert into quote_master_trims(id,name,normalized_name,specification,supplier,unit,default_loss_rate,unit_price,default_usage) values ('thread','缝线','缝线','涤纶线','禾丰线业','套',0,0.9,1),('button','纽扣','纽扣','16L','东江辅料','颗',5,0.2,4)",
  );
  const rows = [
    [
      "FX-670",
      "落肩圆领短袖",
      0,
      "棉氨汗布",
      "95%棉 5%氨纶",
      100,
      12,
      2,
      100,
      29,
      28.5,
    ],
    [
      "PT-042",
      "格纹直筒长裤",
      1,
      "弹力格纹布",
      "68%涤纶 30%粘纤 2%氨纶",
      132,
      17.5,
      1.95,
      9000,
      null,
      38,
    ],
    [
      "SK-222",
      "双层百褶短裙",
      0,
      "斜纹布",
      "100%涤纶",
      92,
      19.8,
      2.3,
      6000,
      null,
      36,
    ],
    [
      "DR-992",
      "收腰短袖连衣裙",
      2,
      "天丝棉斜纹",
      "60%莱赛尔 40%棉",
      210,
      32.8,
      4.8,
      2500,
      109.3,
      106,
    ],
    [
      "JK-318",
      "翻领工装外套",
      1,
      "水洗帆布",
      "100%棉",
      168,
      24.3,
      3.7,
      1800,
      null,
      68,
    ],
  ];
  for (const [
    i,
    [
      id,
      title,
      j,
      fabric,
      composition,
      length,
      unitPrice,
      wage,
      quantity,
      confirmed,
      target,
    ],
  ] of rows.entries()) {
    const [brand, person] = brands[j],
      date = "2026-12-" + (19 - i),
      multi = i === 1 || i === 3;
    await sql(
      "insert into quote_master_fabrics(id,name,normalized_name,composition,net_width_cm,gsm,default_loss_rate,supplier,unit_price,purchase_unit) values ($1,$2,$2,$3,150,$4,$5,'锦和纺织',$6,'meter')",
      [
        "fabric" + i,
        fabric,
        composition,
        180 + 10 * i,
        i === 0 ? 0 : 5,
        unitPrice,
      ],
    );
    let q = model("quote-view-model").createQuoteDraft(
      id,
      "QT-DEMO-00" + (i + 1),
      date,
      {
        manufacturingCountry: "柬埔寨",
        manufacturingPresetId: "kh",
        manufacturingPresetName: "柬埔寨制作",
        laborCurrency: "USD",
        usdCnyRate: j === 0 ? 6.7 : 6.5,
        markupRate: i === 0 ? 0 : 5,
        includeFreight: true,
        freightAmount: 1,
      },
    );
    let r = q.revisions[0];
    r.createdBy = "本地演示";
    r.createdAt = date + "T01:00:00Z";
    Object.assign(r.baseInfo, {
      brandId: "brand" + j,
      brandName: brand,
      salespersonId: "rep" + j,
      salespersonName: person,
      quoteStyleNo: id,
      styleName: title,
    });
    const p = r.priceVersions[0];
    p.quantity = quantity;
    p.fabrics = [
      {
        id: id + "-fabric",
        lineGroupId: "fabric",
        sourceLibraryItemId: "fabric" + i,
        name: fabric,
        composition,
        segmentLengthCm: length,
        netWidthCm: 150,
        gsm: 180 + 10 * i,
        lossRate: i === 0 ? 0 : 5,
        supplier: "锦和纺织",
        unitPrice,
        purchaseUnit: "meter",
      },
    ];
    p.trims = [
      {
        id: id + "-thread",
        lineGroupId: "thread",
        name: "缝线",
        specification: "涤纶线",
        supplier: "禾丰线业",
        sourceLibraryItemId: "thread",
        sourceOrigin: "library",
        usage: 1,
        unit: "套",
        lossRate: 0,
        unitPrice: 0.9,
      },
      {
        id: id + "-pack",
        lineGroupId: "pack",
        name: "包装材料",
        specification: "防尘袋及吊牌",
        supplier: "嘉和包装",
        sourceLibraryItemId: null,
        usage: 1,
        unit: "套",
        lossRate: 0,
        unitPrice: 1,
      },
    ];
    p.labor = { value: wage, description: "车缝与整烫" };
    p.otherCosts = [
      {
        id: id + "-delivery",
        name: "运费",
        source: "manual",
        specification: "",
        usage: 1,
        unit: "件",
        unitPrice: 1,
        lossRate: 0,
        amount: 1,
      },
    ];
    if (multi) {
      const next = model("quote-calculations").copyPriceVersion(p, {
        id: id + "-alt",
        name: "加厚款",
        quantity,
        description: "",
      });
      next.fabrics[0].unitPrice += 3;
      next.fabrics[0].independentFields = ["unitPrice"];
      next.labor.value += 0.15;
      r.priceVersions.push(next);
    }
    const wf = model("quote-workflows");
    r.confirmationSummary = wf.summarizeRevisionConfirmations(r);
    if (multi) {
      q = wf.createRevisionFromSnapshot(q, {
        sourceRevisionId: r.revisionId,
        revisionId: id + "-v2",
        createdBy: "本地演示",
        nowIso: date + "T10:00:00Z",
        reason: "其他",
        note: "面料单价更新",
      });
      r = q.revisions.at(-1);
      for (const pv of r.priceVersions) pv.fabrics[0].unitPrice += 0.7;
    }
    q.activeEstimateCost = model(
      "estimate-cost",
    ).createEstimateCostFromRevision({
      quoteId: id,
      revision: r,
      id: id + "-estimate",
      generatedAt: date + "T10:15:00Z",
      generatedBy: "本地演示",
    });
    q.activeEstimateCost.fabrics[0].unitPrice =
      Math.round(unitPrice * 90) / 100;
    q.activeEstimateCost.pricingParameters.markupRate = 5;
    await repo.create(m("quotes/model").quoteSnapshotFromBrowser(q));
    let version = 1;
    for (const [k, pv] of r.priceVersions.entries()) {
      const ref = { revisionId: r.revisionId, priceVersionId: pv.id };
      const setTarget = (value, previousId = null) =>
        m("quotes/price-records").priceRecords(pool, actor, id, {
          ...ref,
          kind: "target",
          action: "save",
          expectedVersion: version,
          target: String(value),
          previousId,
        });
      const h = await setTarget(target + 5 * k);
      if (i === 1 && k === 0) await setTarget(target + 1.5, h[0].id);
      if (confirmed !== null) {
        await m("quotes/service")
          .createTrustedQuoteService(pool)
          .confirmationWorkflow(actor, id, {
            ...ref,
            action: "confirmation.save", lockExceptionReason: "演示已核价，其他方案按原资料锁定",
            expectedVersion: version,
            confirmedGarmentPrice: k ? "116.50" : String(confirmed),
            confirmedLaborPrice: String(pv.labor.value),
            businessDate: date,
            note: "演示订单确认",
          });
        version++;
      }
    }
    await m("attachments/service")
      .createAttachmentService(pool, storage)
      .upload(actor, id, r.revisionId, version, {
        name: id + ".png",
        mimeType: "image/png",
        kind: "image",
        bytes: await require("./art.cjs")(i),
        uploadToken: randomUUID(),
      });
    if (i !== 1) {
      const order = (
        await m("sales-orders/service").createAinuokeSalesOrder(pool, actor, {
          source: {
            sourceId: "DEMO-" + id.slice(-3),
            sourceRowIdentity: "ROW-" + i,
            salesContractNo: "DEMO-" + id.slice(-3),
            insideOrderNo: "IN-" + i,
            lifecycleStatusRaw: "生效",
            contractDate: date,
            contractDeliveryDate: day(18 + i * 4),
            styleNo: id,
            companyNameSnapshot: "青禾制衣",
            customerNameSnapshot: brand + "服饰",
            brandNameSnapshot: brand,
            quantity,
            sourceHash: "DEMO-" + id.slice(-3),
            fetchedAt: date + "T11:00:00Z",
          },
          colors: [
            {
              sourceLineIdentity: "black",
              colorName: "墨黑",
              quantity: quantity * 0.4,
              deliveryDate: null,
              sourceHash: "black",
            },
            {
              sourceLineIdentity: "green",
              colorName: "松绿",
              quantity: quantity * 0.6,
              deliveryDate: null,
              sourceHash: "green",
            },
          ],
        })
      ).salesOrder.id;
      const ids = [];
      for (const [name, variant, vendor, unit, count, received] of [
        [
          fabric,
          "松绿 · 150 cm",
          "锦和纺织",
          "米",
          quantity * 2,
          i === 4 ? null : quantity * 2,
        ],
        [
          "拉链",
          "3 号 · 墨黑",
          "盛达拉链",
          "条",
          quantity,
          i === 2 ? quantity / 2 : quantity,
        ],
        ["洗唛", "白底黑字", "东江辅料", "枚", quantity, quantity],
      ]) {
        const key = randomUUID();
        ids.push(key);
        await sql(
          "insert into wo_cargo_lines(id,order_id,name,variant,supplier,unit,supply,demand,inbound) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [
            key,
            order,
            name,
            variant,
            vendor,
            unit,
            name === "洗唛" ? "客供" : "自购",
            count,
            received,
          ],
        );
      }
      const ship = randomUUID();
      await sql(
        "insert into wo_cargo_shipments(id,invoice,mode,departed,eta,note) values($1,$2,$3,$4,$5,$6)",
        [
          ship,
          "NB-260" + (80 + i),
          i === 3 ? "海运" : "陆运",
          day(-7),
          i === 4 ? null : day(i - 2),
          "宁波 → 金边",
        ],
      );
      for (const k of [1, 2])
        await sql(
          "insert into wo_cargo_allocations(shipment,line,amount,arrived) values($1,$2,$3,$4)",
          [
            ship,
            ids[k],
            quantity / 2,
            i === 3 || (i === 2 && k === 1) ? day(-1) : null,
          ],
        );
      if (confirmed !== null) {
        const b = m("sales-orders/business-source-service"),
          selection = {
            kind: "quote",
            quoteId: id,
            revisionId: r.revisionId,
            priceVersionId: p.id,
          };
        const preview = await b.previewOrderBusinessSource(
          pool,
          actor,
          order,
          selection,
        );
        await b.adoptOrderBusinessSource(pool, actor, order, {
          selection,
          requestId: randomUUID(),
          expectedVersion: 0,
          fingerprint: preview.fingerprint,
          reason: "关联本地演示报价",
        });
      }
    }
    console.log("已准备", id);
  }
  await require("./production.cjs")({ pool, m, actor, day });
};
