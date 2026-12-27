import type { IncomingMessage, ServerResponse } from "node:http";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { HttpError } from "../server/http/errors.ts";
import { readJsonBody } from "../server/http/request.ts";
import { calculate, type Result } from "./engine.ts";
import { policies, stages, validDay, type Input } from "./model.ts";
import { strategies } from "./shipping.ts";
import { sample } from "./sample.ts";
import type { Catalog, Portfolio } from "./local-catalog.ts";
import { demoTracking, demoDemand } from "./demo-tracking.ts";

type Saved = { id: number; name: string; input: Input; result: Result };
const version = sample().version;
const bodyLimit = 4 * 1024 * 1024;
const limits = {
  orders: 100,
  groups: 100,
  materials: 500,
  segments: 500,
  events: 5000,
  usage: 1000,
};

// A browser submits only scenario parameters. No server paths, commands,
// externally calculated balances or nested spreadsheet objects are accepted.
type Check = (value: unknown) => boolean;
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const shape =
  (fields: Record<string, Check>): Check =>
  (v) =>
    object(v) &&
    Object.keys(v).every((k) => Object.hasOwn(fields, k)) &&
    Object.entries(fields).every(([k, check]) => check(v[k]));
const list =
  (check: Check, max: number): Check =>
  (v) =>
    Array.isArray(v) && v.length <= max && v.every(check);
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v);
const oneOf =
  (values: readonly string[]): Check =>
  (v) =>
    typeof v === "string" && values.includes(v);
const text: Check = (v) =>
  typeof v === "string" && v.length <= 256 && !v.includes("\0");
const id: Check = (v) =>
  typeof v === "string" &&
  !!v.trim() &&
  v.length <= 100 &&
  !Object.hasOwn(Object.prototype, v) &&
  !v.includes("\0");
const number: Check = (v) =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12;
const nullable: Check = (v) => v === null || number(v);
const map: Check = (v) =>
  object(v) &&
  Object.keys(v).length <= 366 &&
  Object.entries(v).every(([key, value]) => id(key) && number(value));
const flag = optional((v) => typeof v === "boolean");
const str = optional(text),
  num = optional(number),
  days = list(text, 366);
const schema = shape({
  version: text,
  updated: text,
  today: (v) => typeof v === "string" && validDay(v),
  basis: oneOf(["confirmed", "expected", "simulation"]),
  autoTransport: flag,
  policy: oneOf(policies),
  orders: list(
    shape({
      id,
      contract: id,
      style: text,
      color: text,
      qty: number,
      done: number,
      due: text,
      priority: number,
      size: str,
      body: str,
      internal: str,
      brand: str,
      customer: str,
      owner: str,
      po: str,
      code: str,
      styleRef: str,
      shipped: num,
      shipDate: str,
      total: num,
    }),
    limits.orders,
  ),
  groups: list(
    shape({
      id,
      priority: number,
      capacity: nullable,
      week: list(number, 7),
      off: days,
      on: days,
      daily: optional(map),
      site: str,
      workshop: str,
      type: optional(oneOf(["内部", "样衣", "外发"])),
    }),
    limits.groups,
  ),
  segments: list(
    shape({
      id,
      order: id,
      group: id,
      start: text,
      qty: number,
      mode: oneOf(["capacity", "average", "history", "custom", "ramp"]),
      rate: num,
      days: num,
      ramp: optional(list(number, 366)),
      daily: optional(map),
      pause: optional(days),
      locked: flag,
    }),
    limits.segments,
  ),
  materials: list(
    shape({
      id,
      name: text,
      unit: text,
      contracts: list(id, limits.orders),
      supplier: text,
      stale: flag,
      review: str,
      factors: optional(map),
      safety: num,
      purchaseDays: num,
      quantum: num,
      spec: str,
      color: str,
      kind: str,
      ready: str,
      supplements: optional(
        list(
          shape({
            qty: (v) => number(v) && (v as number) > 0,
            ready: (v) => typeof v === "string" && validDay(v),
          }),
          366,
        ),
      ),
      supplierDate: str,
      way: optional(oneOf(["厂供", "自购", "客供", "海外采购"])),
      allowed: optional(list(text, 32)),
      purchase: num,
    }),
    limits.materials,
  ),
  events: list(
    shape({
      id,
      material: id,
      qty: nullable,
      date: text,
      unit: text,
      kind: oneOf([
        "opening",
        "domestic",
        "extra",
        "reserve",
        "plan",
        "lock",
        "dispatch",
        "ship",
        "receive",
        "issue",
        "consume",
      ]),
      ref: str,
      eta: str,
      mode: str,
      abnormal: flag,
      contract: str,
      booked: str,
      fromDomestic: flag,
      pinned: flag,
      evidence: optional(oneOf(["assumed", "aggregate", "cargo", "undated"])),
      invoice: str,
      cargoGroup: str,
    }),
    limits.events,
  ),
  usage: list(
    shape({
      order: id,
      material: id,
      stage: oneOf(stages),
      process: str,
      part: str,
      source: str,
      gross: num,
      net: num,
      loss: num,
      fixed: num,
      confirmed: num,
      applicable: num,
      original: num,
      offset: num,
      prep: num,
      inspect: num,
      buffer: num,
      whole: flag,
      minimum: num,
    }),
    limits.usage,
  ),
  shipping: shape({
    strategy: oneOf(strategies),
    modes: list(
      shape({
        name: id,
        days: number,
        rate: num,
        urgent: flag,
        weekdays: optional(list(number, 7)),
      }),
      32,
    ),
    holidays: optional(days),
    bookingDays: num,
    pickupDays: num,
    customsDays: num,
    supplierDays: num,
    extraDays: num,
    ready: str,
    supplierDate: str,
    departure: str,
    customMode: str,
    customQty: num,
    allowed: optional(list(text, 32)),
  }),
});

function fail(status: number, reason: string): never {
  throw new HttpError(status, "planning", reason);
}

export function validate(
  value: unknown,
  expected: string = version,
): asserts value is Input {
  if (!object(value)) fail(400, "请提供模拟输入");
  for (const [key, max] of Object.entries(limits)) {
    const rows = value[key];
    if (Array.isArray(rows) && rows.length > max)
      fail(413, `本地试算 ${key} 上限为 ${max} 行`);
  }
  if (!schema(value) || value.version !== expected)
    fail(400, "模拟数据字段、类型或版本不匹配");
  const input = value as Input;
  const groups = new Map(input.groups.map((g) => [g.id, g]));
  const lines = new Map<string, number>();
  for (const u of input.usage)
    lines.set(u.order, (lines.get(u.order) ?? 0) + 1);
  // A small JSON body could otherwise expand into millions of plan/material rows.
  // Every positive date override can add at most one slot to the normal rate.
  let slots = 0,
    flows = 0;
  for (const s of input.segments) {
    const g = groups.get(s.group);
    const rate =
      s.mode === "capacity"
        ? g?.capacity
        : s.mode === "ramp"
          ? Math.min(...(s.ramp ?? []))
          : s.rate;
    const base =
      s.mode === "average"
        ? (s.days ?? 0)
        : rate && rate > 0
          ? Math.ceil(s.qty / rate)
          : 0;
    const count = Math.min(
      Math.max(0, s.qty),
      Math.max(0, base) +
        Object.keys(s.daily ?? {}).length +
        Object.keys(g?.daily ?? {}).length,
    );
    slots += count;
    flows += count * (lines.get(s.order) ?? 0);
    if (slots > 10000 || flows > 25000)
      fail(413, "试算展开过大，请缩短排期或减少物料行");
  }
}

const create = `
  CREATE TABLE IF NOT EXISTS planning_scenarios (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    input TEXT NOT NULL CHECK(json_valid(input)),
    result TEXT NOT NULL CHECK(json_valid(result)),
    source_version TEXT GENERATED ALWAYS AS (json_extract(input,'$.version')) STORED NOT NULL,
    revision TEXT GENERATED ALWAYS AS (json_extract(result,'$.revision')) STORED NOT NULL,
    calculated_at TEXT GENERATED ALWAYS AS (json_extract(result,'$.time')) STORED NOT NULL
  ) STRICT;
  CREATE TRIGGER IF NOT EXISTS planning_keep_revision BEFORE UPDATE ON planning_scenarios
    BEGIN SELECT RAISE(ABORT, 'append only'); END;
  CREATE TRIGGER IF NOT EXISTS planning_keep_history BEFORE DELETE ON planning_scenarios
    BEGIN SELECT RAISE(ABORT, 'append only'); END;
`;
const select = "SELECT id,name,input,result FROM planning_scenarios";
function saved(row: Record<string, SQLOutputValue>): Saved {
  return {
    id: Number(row.id),
    name: String(row.name),
    input: JSON.parse(String(row.input)),
    result: JSON.parse(String(row.result)),
  };
}
function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

export function api(database: string, readOnly = false, catalog?: Catalog) {
  const db = new DatabaseSync(database, { readOnly });
  try {
    if (!readOnly) db.exec(create);
    db.prepare(select + " LIMIT 0").all();
  } catch (error) {
    db.close();
    throw error;
  }
  let exporting = false;
  let current: { key: string; portfolio: Portfolio } | undefined;
  function selection(source: Catalog, req: IncomingMessage) {
    const key = req.headers["x-planning-selection"];
    if (
      req.headers["sec-fetch-site"] !== "same-origin" ||
      typeof key !== "string"
    )
      fail(403, "仅限本机试排页面访问");
    if (current?.key === key) return current.portfolio;
    if (!/^(default|C\d{3}(?:,C\d{3}){0,11})\|[01]$/.test(key))
      fail(400, "选单参数无效");
    const [keys, split] = key.split("|");
    let portfolio: Portfolio;
    try {
      portfolio = source.select(
        keys === "default" ? undefined : keys.split(","),
        split === "1",
      );
    } catch {
      return fail(400, "选单无效，请重新选择可试排的合同");
    }
    validate(portfolio.input, portfolio.input.version);
    current = { key, portfolio };
    return portfolio;
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    try {
      const host = "127.0.0.1:" + req.socket.localPort;
      const origin = "http://" + host;
      if (
        req.socket.remoteAddress !== "127.0.0.1" ||
        req.headers.host !== host ||
        (req.headers.origin !== undefined && req.headers.origin !== origin) ||
        (req.headers["sec-fetch-site"] &&
          !["same-origin", "none"].includes(req.headers["sec-fetch-site"]))
      )
        fail(403, "仅限本机同源访问");
      const route = req.url ?? "";
      const portfolio = catalog && selection(catalog, req);
      const scope = portfolio?.input.version ?? version;
      if (route === "/api/local" && portfolio) {
        if (req.method !== "GET") fail(405, "请使用 GET 读取选单");
        return json(res, portfolio);
      }
      const page = /^\/api\/history(?:\?before=([1-9]\d{0,14}))?$/.exec(route);
      if (page) {
        if (req.method !== "GET") fail(405, "请使用 GET 查询历史");
        return json(
          res,
          db
            .prepare(
              select +
                " WHERE source_version=? AND id < ? ORDER BY id DESC LIMIT 8",
            )
            .all(scope, Number(page[1] ?? Number.MAX_SAFE_INTEGER))
            .map(saved),
        );
      }
      if (
        !["/api/save", "/api/calculate", "/api/export", "/api/demo"].includes(
          route,
        )
      )
        fail(404, "接口不存在");
      if (req.method !== "POST") fail(405, "请使用 POST 提交试算");
      if (req.headers.origin !== origin || req.headers["x-planning"] !== "1")
        fail(403, "缺少本机同源试算标识");
      if (readOnly && route === "/api/save")
        fail(403, "当前试算库只读，不能保存");
      if (Number(req.headers["content-length"]) > bodyLimit)
        fail(413, "试算请求超过 4 MiB");
      const body = await readJsonBody(req, bodyLimit);
      const keys =
        route === "/api/demo"
          ? ["input", "source", "query"]
          : route === "/api/save"
            ? ["name", "input"]
            : route === "/api/export"
              ? ["ids", "input"]
              : ["input"];
      if (Object.keys(body).some((k) => !keys.includes(k)))
        fail(400, "存在未授权的提交字段");
      const { input, name, ids } = body;
      validate(input, scope);
      let result: Result;
      try {
        result = calculate(input);
      } catch {
        return fail(422, "试算未完成，请核对订单、排单和物料池标识及数量");
      }
      if (route === "/api/calculate") return json(res, result);
      if (route === "/api/demo") {
        const { source, query } = body;
        if (typeof query !== "string" || query.length > 4096)
          fail(400, "试算查询参数无效");
        const params = new URLSearchParams(query);
        if (source === "materials")
          return json(res, demoTracking(input, result, params));
        if (source === "demand") {
          const panel = demoDemand(input, result, params);
          if (!panel) fail(404, "未找到该物料");
          return json(res, panel);
        }
        fail(400, "不支持该试算查询");
      }
      if (route === "/api/save") {
        // Only persist graphs that can be loaded in the interactive editor.
        // Incomplete snapshots are still analysable through /api/calculate.
        const orders = new Set(input.orders.map((o) => o.id));
        const groups = new Set(input.groups.map((g) => g.id));
        const materials = new Set(input.materials.map((m) => m.id));
        const recipes = new Set(input.usage.map((u) => u.order));
        if (
          !input.segments.length ||
          input.segments.some(
            (s) =>
              !orders.has(s.order) ||
              !groups.has(s.group) ||
              !recipes.has(s.order),
          ) ||
          input.usage.some(
            (u) => !orders.has(u.order) || !materials.has(u.material),
          ) ||
          input.events.some((e) => !materials.has(e.material))
        )
          fail(422, "方案引用的订单、组别、排单段或用量不完整，请先核对");
        if (
          typeof name !== "string" ||
          !text(name) ||
          !name.trim() ||
          name.trim().length > 80
        )
          fail(400, "方案名称须为 1 至 80 个字符");
        const insert = db.prepare(
          "INSERT INTO planning_scenarios(name,input,result) VALUES(?,?,?)",
        );
        const key = insert.run(
          name.trim(),
          JSON.stringify(input),
          JSON.stringify(result),
        );
        return json(res, {
          id: Number(key.lastInsertRowid),
          name: name.trim(),
          input,
          result,
        });
      }
      if (
        !Array.isArray(ids) ||
        ids.length > 20 ||
        new Set(ids).size !== ids.length ||
        !ids.every((n) => Number.isSafeInteger(n) && n > 0)
      )
        fail(400, "请选择最多 20 个不同的已保存方案");
      if (exporting) fail(409, "已有导出正在生成，请稍后重试");
      const lookup = db.prepare(select + " WHERE source_version=? AND id=?");
      const comparisons = ids.map((n) => {
        const row = lookup.get(scope, n);
        if (!row) fail(404, "未找到指定的历史方案");
        return saved(row);
      });
      exporting = true;
      try {
        const { workbook } = await import("./excel.ts");
        const bytes = await workbook(input, result, comparisons);
        res.writeHead(200, {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="WeaveOps-planning-${input.today}.xlsx"`,
        });
        res.end(bytes);
      } finally {
        exporting = false;
      }
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (error instanceof HttpError) {
        json(res, { error: error.message }, error.status);
      } else {
        json(res, { error: "本机试算库或导出不可用，请稍后重试" }, 500);
      }
    }
  }
  return { handle, close: () => db.close() };
}
