import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { TrustedIdentity } from "../auth/session.js";
import { readCurrentActor } from "../auth/current-actor.js";
import { ownedContracts, trialOrderIds } from "./contract-scope.js";
import type { TrialContract } from "../ainuoke-source/material-trial.js";
import { getSalesOrderById } from "../sales-orders/repository.js";
import { requireVerifiedOrderBusiness } from "../sales-orders/identity-service.js";
import { requirePermission } from "../auth/permissions.js";
import { HttpError } from "../http/errors.js";
import {
  assertOrderCommandsAvailable,
  type OrderCommandMode,
} from "../sales-orders/command-control.js";

function fail(message: string, status = 400): never {
  throw new HttpError(status, "cargo_invalid", message);
}
function str(x: unknown, optional = false) {
  if (
    typeof x !== "string" ||
    (!optional && !x.trim()) ||
    x.length > 180 ||
    x.includes("\0")
  )
    return fail("请核对必填内容，每项最多 180 字");
  return x.trim();
}
function uuid(x: unknown) {
  const v = str(x);
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(v))
    fail("记录标识无效");
  return v;
}
function day(x: unknown) {
  const v = str(x);
  if (
    !/^\d{4}-\d\d-\d\d$/.test(v) ||
    v < "1900-01-01" ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    fail("请输入有效日期");
  return v;
}
function qty(x: unknown, zero = false) {
  const v = str(x);
  if (!/^(0|[1-9]\d{0,13})(\.\d{1,4})?$/.test(v) || (!zero && Number(v) === 0))
    fail("数量须为有效正数，最多四位小数");
  return v;
}
export async function journalRows(c: PoolClient, orderId?: string) {
  const params = orderId ? [orderId] : [];
  const live = "select id from sales_orders where lifecycle_state<>'cancelled'";
  const lineScope = `select id from wo_cargo_lines where order_id in (${live})${orderId ? " and order_id=$1" : ""}`;
  const lines = (
    await c.query(
      `select * from wo_cargo_balance_v3 where id in (${lineScope}) order by name,id`,
      params,
    )
  ).rows;
  const documents = (
    await c.query(
      `
      select d.id,d.line,d.kind,d.reference,d.happened::text,d.expected::text,d.amount,d.note,
        d.voided_at,d.void_reason, d.amount-coalesce(sum(a.amount),0) as remaining
      from wo_cargo_documents d left join wo_cargo_issue_links k on k.document=d.id
      left join wo_cargo_allocations a on a.shipment=k.shipment and a.line=k.line
      where d.line in (${lineScope}) ${orderId ? "and d.voided_at is null" : ""}
      group by d.id order by d.happened desc,d.created_at desc`,
      params,
    )
  ).rows;
  const shipments = (
    await c.query(
      `select s.id,s.invoice,s.mode,s.note,s.version,s.departed::text,s.eta::text,
 json_agg(json_build_object('line',a.line,'amount',a.amount::text,'arrived',a.arrived::text,'issue',k.document) order by a.line) as items
 from wo_cargo_shipments s join wo_cargo_allocations a on a.shipment=s.id left join wo_cargo_issue_links k on k.shipment=a.shipment and k.line=a.line
 where a.line in (${lineScope})
 group by s.id order by s.departed desc,s.invoice`,
      params,
    )
  ).rows;
  return { lines, documents, shipments };
}
export async function cargoRead(
  pool: Pool,
  actor: TrustedIdentity,
  trial?: TrialContract[],
) {
  requirePermission(actor.permissions, "order.view");
  const c = await pool.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const links = actor.permissions.includes("quote.view")
      ? (
          await c.query(
            `select h.sales_order_id as "orderId",v.quote_id as "quoteId",v.revision_id as "revisionId" from sales_order_commercial_heads h join sales_order_commercial_versions v on v.id=h.current_version_id
             join sales_orders so on so.id=h.sales_order_id where so.lifecycle_state<>'cancelled'`,
          )
        ).rows
      : [];
    const canRead = actor.permissions.includes("style_progress.read");
    let trialOrders: string[] | undefined;
    if (canRead && trial) {
      const current = await readCurrentActor(c, actor);
      requirePermission(current.permissions, "order.view");
      requirePermission(current.permissions, "style_progress.read");
      trialOrders = trialOrderIds(await ownedContracts(c), trial);
    }
    const { lines, documents, shipments } = canRead
      ? await journalRows(c)
      : { lines: [], documents: [], shipments: [] };
    const history =
      canRead && actor.permissions.includes("style_progress.view_history")
        ? (
            await c.query(
              `select h.item_id,h.command,u.display_name,h.created_at from wo_cargo_history h join app_users u on u.id=h.actor
               where not exists (select 1 from wo_cargo_lines l join sales_orders so on so.id=l.order_id
                 where so.lifecycle_state='cancelled' and (l.id=h.item_id or l.id::text=h.command->>'id'
                   or l.id in (select line from wo_cargo_allocations where shipment=h.item_id)
                   or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(h.command->'items')='array' then h.command->'items' else '[]' end) i where i->>'line'=l.id::text)))
               order by h.seq desc limit 100`,
            )
          ).rows
        : [];
    await c.query("COMMIT");
    return { links, lines, shipments, documents, history, trialOrders };
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function cargoWrite(
  pool: Pool,
  actor: TrustedIdentity,
  mode: OrderCommandMode,
  b: Record<string, unknown>,
) {
  await assertOrderCommandsAvailable(pool, actor, mode);
  const req = uuid(b.requestId);
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const perms = (await readCurrentActor(c, actor, true)).permissions;
    for (const p of [
      "order.view",
      "style_progress.read",
      "style_progress.edit",
    ] as const)
      requirePermission(perms, p);
    await c.query("SELECT require_order_commands_enabled()");
    await c.query("SELECT pg_advisory_xact_lock(648190025)");
    const existing = (
      await c.query(
        "SELECT actor=$2 AND command=$3::jsonb as ok,item_id FROM wo_cargo_history WHERE request_id=$1",
        [req, actor.internalUserId, JSON.stringify(b)],
      )
    ).rows[0];
    if (existing) {
      if (!existing.ok) fail("请求编号已使用", 409);
      await c.query("COMMIT");
      return { id: existing.item_id };
    }
    const order = async (id: string) => {
      await requireVerifiedOrderBusiness(c, id, true);
      await c.query("SELECT id FROM sales_orders WHERE id=$1 FOR SHARE", [id]);
      const r = await getSalesOrderById(c, id);
      if (
        !r ||
        r.attribution?.historicalDuplicate ||
        r.sourceLifecycle?.state === "source_deleted" ||
        ["completed", "cancelled"].includes(r.lifecycleState)
      )
        fail("订单不存在或已经结束", 409);
    };
    const line = async (id: string, version: unknown) => {
      const r = (
        await c.query("SELECT * FROM wo_cargo_lines WHERE id=$1 FOR UPDATE", [
          id,
        ])
      ).rows[0];
      if (!r || r.version !== version) fail("物料已变更，请刷新后复核", 409);
      await order(r.order_id);
      return r;
    };
    let id = randomUUID() as string;
    if (b.action === "purchaseGroup") {
      if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100)
        fail("每次请选择 1 至 100 条采购分配");
      const reference = str(b.reference),
        date = day(b.date),
        expected = b.expected ? day(b.expected) : null;
      if (expected && expected < date) fail("预计到仓日不能早于采购日");
      if (
        !(
          await c.query(
            "select $1::date <= (now() at time zone 'Asia/Shanghai')::date as valid",
            [date],
          )
        ).rows[0].valid
      )
        fail("采购日期不能晚于今天");
      const seen = new Set<string>();
      let identity = "";
      for (const item of b.items) {
        if (!item || typeof item !== "object") fail("分配格式无效");
        const target = uuid(item.line);
        if (seen.has(target)) fail("同一需求请只分配一次");
        const r = await line(target, item.version);
        const key = JSON.stringify([r.supplier, r.name, r.variant, r.unit]);
        if (
          r.supply !== "自购" ||
          (identity && identity !== key) ||
          (b.items.length > 1 && (!r.supplier.trim() || !r.variant.trim()))
        )
          fail("仅可合并供应商、品名、规格和单位相同的自购需求");
        identity = key;
        if (!seen.size) id = target;
        seen.add(target);
        await c.query(
          "insert into wo_cargo_documents(id,line,kind,reference,happened,amount,expected,note) values ($1,$2,'purchase',$3,$4,$5,$6,$7)",
          [
            randomUUID(),
            target,
            reference,
            date,
            qty(item.amount),
            expected,
            str(b.note, true),
          ],
        );
        await c.query(
          "update wo_cargo_lines set version=version+1 where id=$1",
          [target],
        );
      }
    } else if (b.action === "line") {
      await order(uuid(b.order));
      if (!["自购", "客供", "厂供"].includes(str(b.supply)))
        fail("供料方式无效");
      await c.query(
        "insert into wo_cargo_lines(id,order_id,name,variant,supplier,unit,supply,demand,inbound) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [
          id,
          b.order,
          str(b.name),
          str(b.variant, true),
          str(b.supplier),
          str(b.unit),
          b.supply,
          qty(b.demand),
          b.inbound === "" ? null : qty(b.inbound, true),
        ],
      );
    } else if (b.action === "demand") {
      id = uuid(b.id);
      await line(id, b.version);
      str(b.note);
      await c.query(
        "update wo_cargo_lines set demand=$2,version=version+1 where id=$1",
        [id, qty(b.demand)],
      );
    } else if (
      b.action === "purchase" ||
      b.action === "receive" ||
      b.action === "issue" ||
      b.action === "void"
    ) {
      id = uuid(b.id);
      const r = await line(id, b.version);
      if (b.action === "void") {
        const doc = (
          await c.query(
            "select * from wo_cargo_documents where id=$1 and line=$2 and voided_at is null for update",
            [uuid(b.document), id],
          )
        ).rows[0];
        if (!doc) fail("单据已变更，请刷新核对", 409);
        if (
          (
            await c.query(
              "select 1 from wo_cargo_issue_links where document=$1",
              [doc.id],
            )
          ).rowCount
        )
          fail("已分配到出运批次，不能作废出库单");
        if (
          doc.kind === "receive" &&
          (
            await c.query(
              "select 1 from wo_cargo_history where item_id=$1 and created_at>(select created_at from wo_cargo_documents where id=$2) and command->>'action'='inbound'",
              [id, doc.id],
            )
          ).rowCount
        )
          fail("此单之后已校正累计入库，请通过校正累计入库核对");
        if (
          doc.kind === "receive" &&
          !(
            await c.query(
              "update wo_cargo_lines set inbound=inbound-$2 where id=$1 and inbound-$2 >= (select committed from wo_cargo_balance_v3 where id=$1)",
              [id, doc.amount],
            )
          ).rowCount
        )
          fail("作废后入库不足，请核对出库与预约");
        await c.query(
          "update wo_cargo_documents set voided_at=now(),void_reason=$2 where id=$1",
          [doc.id, str(b.note)],
        );
        if (doc.kind === "receive")
          await c.query(
            `update wo_cargo_lines set inbound=null where id=$1 and inbound=0
          and exists(select 1 from wo_cargo_documents where line=$1 and initial_unknown)
          and not exists(select 1 from wo_cargo_documents where line=$1 and kind='receive' and voided_at is null)
          and not exists(select 1 from wo_cargo_history where item_id=$1 and command->>'action'='inbound')`,
            [id],
          );
      } else {
        if (b.action === "purchase" && r.supply !== "自购")
          fail("仅自购物料可登记采购");
        const amount = qty(b.amount),
          happened = day(b.date);
        const expected =
          b.action === "purchase" && b.expected ? day(b.expected) : null;
        if (expected && expected < happened) fail("预计到仓日不能早于采购日");
        const balance = (
          await c.query(
            "select $2::date <= (now() at time zone 'Asia/Shanghai')::date as valid, available >= $3::numeric as enough,coalesce(inbound,0)+$3::numeric < 1e14 as fits from wo_cargo_balance_v3 where id=$1",
            [id, happened, amount],
          )
        ).rows[0];
        if (!balance.valid) fail("业务发生日期不能晚于今天");
        if (b.action === "issue" && !balance.enough)
          fail("出库量超出可用入库量，请先核对入库及预约");
        if (b.action === "receive" && !balance.fits)
          fail("累计入库超出数量上限");
        await c.query(
          "insert into wo_cargo_documents(id,line,kind,reference,happened,amount,expected,note,initial_unknown) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [
            randomUUID(),
            id,
            b.action,
            str(b.reference),
            happened,
            amount,
            expected,
            str(b.note, true),
            b.action === "receive" && r.inbound === null,
          ],
        );
        if (b.action === "receive")
          await c.query(
            "update wo_cargo_lines set inbound=coalesce(inbound,0)+$2 where id=$1",
            [id, amount],
          );
      }
      await c.query("update wo_cargo_lines set version=version+1 where id=$1", [
        id,
      ]);
    } else if (b.action === "inbound") {
      id = uuid(b.id);
      await line(id, b.version);
      const n = qty(b.inbound, true);
      if (
        !(
          await c.query(
            "update wo_cargo_lines set inbound=$2,version=version+1 where id=$1 and $2::numeric >= (select committed from wo_cargo_balance_v3 where id=$1)",
            [id, n],
          )
        ).rowCount
      )
        fail("累计入库不能少于已出库与直发预约的合计");
    } else if (b.action === "ship") {
      const departed = day(b.departed),
        eta = b.eta ? day(b.eta) : null;
      if (eta && eta < departed) fail("预计到厂早于发运日");
      if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100)
        fail("请选择 1 至 100 行物料");
      await c.query(
        "insert into wo_cargo_shipments(id,invoice,mode,departed,eta,note) values($1,$2,$3,$4,$5,$6)",
        [id, str(b.invoice), str(b.mode), departed, eta, str(b.note, true)],
      );
      const seen = new Set<string>();
      for (const item of b.items) {
        const key = uuid(item?.line);
        if (seen.has(key)) fail("同一物料行不能重复");
        seen.add(key);
        const r = await line(key, item.version);
        if (r.inbound === null) fail("入库数量待核对");
        const amount = qty(item.amount);
        const issue = item.issue ? uuid(item.issue) : null;
        if (issue) {
          const allowed = await c.query(
            `select 1 from wo_cargo_documents d where d.id=$1 and d.line=$2 and d.kind='issue'
            and d.voided_at is null and d.happened <= $3::date and d.amount >= $4::numeric + (
            select coalesce(sum(a.amount),0) from wo_cargo_issue_links k join wo_cargo_allocations a using(shipment,line) where k.document=d.id)`,
            [issue, key, departed, amount],
          );
          if (!allowed.rowCount)
            fail("出库单不可用，请核对物料、出库日期和未分配数量");
        } else if (
          !(
            await c.query(
              "select 1 from wo_cargo_balance_v3 where id=$1 and available >= $2::numeric",
              [key, amount],
            )
          ).rowCount
        )
          fail("出运数量超出可用入库量");
        await c.query(
          "update wo_cargo_lines set version=version+1 where id=$1",
          [key],
        );
        await c.query(
          "insert into wo_cargo_allocations(shipment,line,amount) values($1,$2,$3)",
          [id, key, amount],
        );
        if (issue)
          await c.query(
            "insert into wo_cargo_issue_links(shipment,line,document) values($1,$2,$3)",
            [id, key, issue],
          );
      }
    } else if (b.action === "eta" || b.action === "arrive") {
      id = uuid(b.id);
      const s = (
        await c.query(
          "select version,departed::text,(now() at time zone 'Asia/Shanghai')::date::text as today from wo_cargo_shipments where id=$1 for update",
          [id],
        )
      ).rows[0];
      if (!s || s.version !== b.version) fail("批次已变更，请刷新后复核", 409);
      const rows = (
        await c.query(
          "select l.order_id,a.line,a.arrived from wo_cargo_allocations a join wo_cargo_lines l on l.id=a.line where shipment=$1",
          [id],
        )
      ).rows;
      if (rows.every((r) => r.arrived)) fail("已全部到厂");
      const date = day(b.date);
      if (date < s.departed) fail("日期不能早于发运日");
      if (b.action === "eta") {
        for (const r of rows) await order(r.order_id);
        await c.query(
          "update wo_cargo_shipments set eta=$2,note=$3 where id=$1",
          [id, date, str(b.note, true)],
        );
      } else {
        if (date > s.today) fail("实际到厂不能晚于今天");
        if (!Array.isArray(b.lines) || !b.lines.length) fail("请选择到厂明细");
        for (const key of b.lines) {
          const r = rows.find((a) => a.line === uuid(key));
          if (!r || r.arrived) fail("请重新核对到厂明细", 409);
          await order(r.order_id);
          if (
            !(
              await c.query(
                "update wo_cargo_allocations set arrived=$3 where shipment=$1 and line=$2 and arrived is null",
                [id, key, date],
              )
            ).rowCount
          )
            fail("重复到厂明细", 409);
        }
      }
      await c.query(
        "update wo_cargo_shipments set version=version+1 where id=$1",
        [id],
      );
    } else fail("未知操作");
    await c.query(
      "insert into wo_cargo_history(request_id,actor,item_id,command) values($1,$2,$3,$4)",
      [req, actor.internalUserId, id, JSON.stringify(b)],
    );
    await c.query("COMMIT");
    return { id };
  } catch (e) {
    await c.query("ROLLBACK");
    if ((e as { code?: string }).code === "23505")
      fail(
        b.action === "ship"
          ? "报关发票号已存在，请勿重复登记"
          : "这行物料已登记过此单号，请核对原单",
        409,
      );
    throw e;
  } finally {
    c.release();
  }
}
