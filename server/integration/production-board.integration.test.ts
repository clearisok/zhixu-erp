import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { resolve } from "node:path";
import pg from "pg";
import type { PermissionKey } from "../../features/permissions/model/permissions.js";
import { createApp } from "../app.js";
import { synchronizePermissionCatalog } from "../auth/permissions.js";
import type { TrustedIdentity } from "../auth/session.js";
import { runMigrations } from "../db/migration-runner.js";
import { executeProductionResourceCommand, type ProductionResource } from "../production-resources/service.js";
import { parseProductionResourceCommand, type ProductionResourceType } from "../production-resources/contract.js";
import { type PlanData, type PlanIntent } from "../production-scheduling/contract.js";
import { createAinuokeSalesOrder } from "../sales-orders/service.js";
import { boardCommand, type BoardBody } from "../../features/production-scheduling/server/production-command.js";
import { createProductionPlanClient } from "../../features/production-scheduling/server/production-plan-client.js";
import {
  saveProductionPlanPending, readProductionPlanPending, acknowledgeProductionPlanPending,
} from "../../features/production-scheduling/server/production-plan-outbox.js";
import { factoryDate } from "../../features/production-scheduling/line-board-display.js";
import { pendingQty, type Workspace } from "../../features/production-scheduling/line-plan.js";
import { startDisposablePostgres } from "./postgres-container.js";

const keys: PermissionKey[] = [
  "order.view",
  "schedule.view",
  "schedule.create",
  "schedule.edit",
  "schedule.complete",
  "ainuoke.sync",
  "settings.production_infrastructure.edit",
  "settings.production_group.edit",
  "settings.outsource_factory.edit",
];
test(
  "Production board uses real orders, native plans and feedback in a private PostgreSQL database",
  { timeout: 180000 },
  async (t) => {
    const postgres = await startDisposablePostgres();
    const pool = new pg.Pool({ connectionString: await postgres.createDatabase("production_scheduling"), max: 12 });
    const allowedOrigins: string[] = [],
      errors: Record<string, unknown>[] = [];
    const server = createServer(
      createApp({
        pool,
        allowedOrigins,
        security: { secureCookies: false, sessionTtlSeconds: 3600 },
        logger: { error: (event) => errors.push(event) },
      }),
    );
    t.after(async () => {
      await new Promise<void>((done) => server.close(() => done()));
      try {
        await pool.end();
      } finally {
        await postgres.stop();
      }
    });
    await runMigrations(pool, resolve("database/migrations"));
    await synchronizePermissionCatalog(pool);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}`;
    allowedOrigins.push(base);
    async function user(name: string, permissions: PermissionKey[]) {
      const row = (
        await pool.query<{ id: string; public_id: string }>(
          "INSERT INTO app_users(username,password_hash,display_name,role) VALUES($1,crypt('synthetic-plan',gen_salt('bf',4)),$2,'viewer') RETURNING id::text,public_id::text",
          [name, "合成排单 " + name],
        )
      ).rows[0];
      await pool.query("INSERT INTO app_roles(id,name) VALUES($1,$1)", [name]);
      await pool.query("INSERT INTO app_user_roles(user_id,role_id) VALUES($1,$2)", [row.id, name]);
      for (const key of permissions)
        await pool.query("INSERT INTO app_role_permissions(role_id,permission_key) VALUES($1,$2)", [name, key]);
      const login = await fetch(base + "/api/v1/auth/login", {
        method: "POST",
        headers: { Origin: base, "X-Zhixu-Request": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ username: name, password: "synthetic-plan" }),
      });
      assert.equal(login.status, 200);
      const actor: TrustedIdentity = {
        internalUserId: row.id,
        userId: row.public_id,
        userName: "UNTRUSTED CALLER NAME",
        username: name,
        permissions,
      };
      return { actor, cookie: login.headers.get("set-cookie")!.split(";")[0], roleId: name };
    }
    const editor = await user("plan.editor", keys),
      viewer = await user("plan.viewer", ["order.view", "schedule.view"]),
      quoteOnly = await user("plan.quote", ["quote.view"]);
    async function request(
      path: string,
      body?: unknown,
      cookie: string | null = editor.cookie,
      method = body === undefined ? "GET" : "POST",
      headers: Record<string, string> = {},
    ) {
      const response = await fetch(base + "/api/v1/production-scheduling" + path, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined ? {} : { Origin: base, "Content-Type": "application/json", "X-Zhixu-Request": "1" }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      return { status: response.status, body: JSON.parse(text), text };
    }
    async function preview(intent: PlanIntent, cookie = editor.cookie) {
      const result = await request("/preview", intent, cookie);
      assert.equal(result.status, 200, result.text);
      return result.body;
    }
    async function command(intent: PlanIntent, cookie = editor.cookie) {
      const result = await preview(intent, cookie);
      return { requestId: randomUUID(), intent: result.intent as PlanIntent, previewHash: String(result.previewHash) };
    }
    async function save(intent: PlanIntent) {
      const input = await command(intent);
      const result = await request("/commands", input);
      assert.equal(result.status, 200, result.text);
      return result.body;
    }
    async function resource(kind: ProductionResourceType, data: unknown): Promise<ProductionResource> {
      const result = await executeProductionResourceCommand(
        pool,
        editor.actor,
        parseProductionResourceCommand({
          requestId: randomUUID(),
          action: "create",
          kind,
          resourceId: null,
          expectedVersion: 0,
          data,
        }),
      );
      assert.equal(result.status, "applied");
      if (result.status !== "applied") assert.fail(JSON.stringify(result));
      return result.resource;
    }
    const calendar = await resource("calendars", {
      name: "合成日历",
      enabled: true,
      remark: "",
      workingWeekdays: [1, 2, 3, 4, 5],
      exceptions: [],
    });
    const site = await resource("sites", {
      name: "合成地点",
      enabled: true,
      remark: "",
      countryCode: null,
      productionCalendarId: calendar.id,
      preProductionSampleLeadDays: 0,
    });
    const group = await resource("groups", {
      name: "合成生产组",
      enabled: true,
      remark: "",
      shortName: "组一",
      productionSiteId: site.id,
      sortOrder: 0,
    });
    const secondGroup = await resource("groups", {
      name: "合成生产组二",
      enabled: true,
      remark: "",
      shortName: "组二",
      productionSiteId: site.id,
      sortOrder: 1,
    });
    const factory = await resource("factories", {
      name: "合成外发厂",
      enabled: true,
      remark: "",
      shortName: "外发",
      contactPerson: "",
      phone: "",
    });
    let serial = 0;
    async function order(colors = true) {
      const n = ++serial;
      const result = await createAinuokeSalesOrder(pool, editor.actor, {
        source: {
          sourceId: "PLAN-" + n,
          sourceRowIdentity: "PLAN-ROW-" + n,
          salesContractNo: "SYN-PLAN-" + n,
          insideOrderNo: "SYN-FACTORY-" + n,
          lifecycleStatusRaw: "生效",
          contractDate: "2027-01-01",
          contractDeliveryDate: "2027-02-01",
          styleNo: "SYNTHETIC-PLAN",
          companyNameSnapshot: "Synthetic",
          customerNameSnapshot: "Synthetic",
          brandNameSnapshot: "Synthetic",
          quantity: 100,
          sourceHash: "SYN-HASH-" + n,
          fetchedAt: "2026-10-20T00:00:00Z",
        },
        colors: colors
          ? [
              {
                sourceLineIdentity: "PLAN-COLOR-" + n,
                colorName: "富贵红",
                quantity: 100,
                deliveryDate: "2027-02-01",
                sourceHash: "COLOR-HASH-" + n,
              },
            ]
          : [],
      });
      return result.salesOrder.id;
    }
    const a = await order(),
      b = await order();
    const planData = (patch: Partial<PlanData> = {}): PlanData => ({
      executionType: "internal",
      executorId: group.id,
      colorId: null,
      plannedQuantity: "30",
      duration: { mode: "workdays", workdays: 2 },
      dates: { mode: "auto_queue", startDate: "2027-01-04" },
      remark: "",
      ...patch,
    });
    async function createIntent(id: string, data = planData()): Promise<PlanIntent> {
      const current = await request("/orders/" + id);
      return {
        action: "create",
        orderId: id,
        expectedPlanVersion: current.body.order.planVersion,
        assignmentId: null,
        expectedVersion: 0,
        data,
      };
    }
    // Use a production day even for a Sunday CI run.
    const observed = factoryDate();
    if (new Date(observed).getUTCDay() === 0) t.mock.timers.enable({ apis: ["Date"], now: Date.parse(observed) - 43200000 });
    const today = factoryDate();
    await save(
      await createIntent(
        a,
        planData({
          executionType: "outsource",
          executorId: factory.id,
          dates: { mode: "manual_fixed", startDate: today, endDate: today },
        }),
      ),
    );
    await save(
      await createIntent(
        b,
        planData({ plannedQuantity: "100", dates: { mode: "manual_fixed", startDate: today, endDate: today } }),
      ),
    );
    // A native placeholder has zero quantity and a zero daily rate. It remains
    // available in order details without consuming capacity or blocking edits.
    await save(await createIntent(a, planData({ plannedQuantity: "0", executorId: secondGroup.id,
      dates: { mode:"manual_fixed", startDate:today, endDate:today } })));
    const read = async () => {
      const res = await request("/lines");
      assert.equal(res.status, 200, res.text);
      return res.body as Workspace;
    };
    let w = await read();
    const row = w.rows.find((r) => r.oid === a)!;
    const line = w.live.slots[0];
    assert.equal(w.plan.groups.length, 2);
    assert.equal(w.live.slots.length, 1);
    assert.equal(w.rows.length, 2);
    assert.equal(row.reserved, 30);
    assert.equal(pendingQty(w.plan, row), 70);
    assert.equal((await pool.query("select * from production_board_workspace")).rowCount, 0);
    const payload = (fields: object) => ({ ...fields, source: w.source, revision: w.revision, requestId: randomUUID() });
    const send = async (fields: object) => {
      const action = payload(fields);
      const res = await request("/lines", action);
      assert.equal(res.status, 200, JSON.stringify([res.body, errors]).slice(0, 500));
      w = res.body as Workspace;
      return action;
    };
    assert.equal((await request("/lines", undefined, quoteOnly.cookie)).status, 403);
    assert.equal((await request("/lines", payload({ mode: "start" }), viewer.cookie)).status, 403);
    assert.equal((await request("/lines/kits?order=" + row.j)).status, 403);
    assert.equal((await request("/lines", payload({ mode: "reset" }))).status, 422);
    // Lost response after commit. A reload must recover this exact operation,
    // distinguish a different payload under the same id and never start twice.
    const cache = new Map<string, string>();
    const tab = {
      getItem: (key: string) => cache.get(key) ?? null,
      setItem: (key: string, value: string) => { cache.set(key, value); },
      removeItem: (key: string) => { cache.delete(key); },
    };
    const scope = { userId: editor.actor.userId };
    const first = boardCommand(payload({ mode: "start" }) as BoardBody);
    const stale = boardCommand(payload({ mode: "start" }) as BoardBody);
    const different = boardCommand({ ...first.intent.body, mode: "undo" });
    const asEditor: typeof fetch = async (path, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Origin", base);
      headers.set("Cookie", editor.cookie);
      return fetch(base + path, { ...init, headers });
    };
    const client = createProductionPlanClient(asEditor);
    const disconnected = createProductionPlanClient(async (path, init) => {
      assert.equal(init?.body, JSON.stringify(first.intent.body));
      const response = await asEditor(path, init);
      assert.equal(response.status, 200, await response.text());
      throw new Error("response lost");
    });
    saveProductionPlanPending(tab, scope, first);
    assert.equal((await client.receipt(first)).state, "unknown");
    await assert.rejects(disconnected.executeBoard(first), /response lost/);
    const recovered = readProductionPlanPending(tab, scope)!;
    assert.deepEqual(recovered, first);
    assert.throws(() => saveProductionPlanPending(tab, scope, stale), /locked/);
    assert.throws(() => acknowledgeProductionPlanPending(tab, scope, different), /locked/);
    await assert.rejects(client.receipt(different));
    const known = await client.receipt(recovered);
    assert.equal(known.state, "known");
    assert.equal(known.result?.status, "applied");
    acknowledgeProductionPlanPending(tab, scope, recovered);
    assert.equal(readProductionPlanPending(tab, scope), null);
    const replay = await client.executeBoard(first);
    assert.equal(replay.outcome.replayed, true);
    assert.equal(replay.workspace!.revision, w.revision + 1);
    w = replay.workspace!;
    assert.equal((await client.execute(stale)).status, "rejected");
    assert.equal((await client.receipt(stale)).result?.status, "rejected");
    assert.equal((await read()).revision, w.revision);
    const dest = w.live.groups.find((g) => g.home === secondGroup.id)!.groupNo;
    const edit = {
      kind: "place",
      id: 0,
      order: row.j,
      group: dest,
      q: 70,
      daily: 20,
      earliest: today,
      capacity: true,
      wait: true,
      before: null,
      details: "",
    };
    assert.equal((await request("/lines", payload({ mode: "edit", edit: { ...edit, q: 71 } }))).status, 422);
    await send({ mode: "edit", edit });
    assert.equal(w.live.slots.length, 1);
    assert.equal(w.plan.slots.length, 2);
    await send({ mode: "undo" });
    assert.equal(w.plan.slots.length, 1);
    await send({ mode: "redo" });
    await send({ mode: "save", note: "排入空组" });
    const summary = async (oid: string) => (await request("/orders/" + oid)).body.summary;
    assert.equal((await summary(a)).accountedQuantity, "100");
    assert.equal((await request("/lines/history")).body.length, 2);
    const report = (action: string, completed: number, extra = {}) =>
      send({ mode: "feedback", input: { action, id: line.id, date: today, completed, ...extra } });
    await report("start", 0);
    await report("progress", 60, { output: 60 });
    assert.equal((await summary(b)).completedQuantity, "60");
    await report("forecast", 60, { daily: 30 });
    await report("pause", 60, { registered: 60, reason: "插单", details: "余量40" });
    assert.equal((await summary(b)).remainingQuantity, "40");
    assert.equal((await read()).live.slots.find((x) => x.id === line.id)?.actualByDate?.[today], 60);
    await send({ mode: "start" });
    await send({ mode: "edit", edit: { ...edit, order: line.order, q: 40 } });
    await send({ mode: "save", note: "跨组返排" });
    assert.equal((await summary(b)).accountedQuantity, "100");
    assert.equal((await summary(b)).completedQuantity, "60");
    assert.equal((await read()).live.slots.find((x) => x.order === line.order && x.group === dest)?.q, 40);
    const newOrder = await order();
    assert.ok((await read()).rows.some((r) => r.oid === newOrder));
    assert.equal((await request("/lines", payload({ mode: "start" }))).status, 409);
    w = await read();
    const added = w.rows.find((r) => r.oid === newOrder)!;
    const spec = { basis: "pending", ids: [added.j], materialMode: "conditional", readyOnly: false };
    const previewed = await request("/lines/preview", payload({ spec }));
    assert.equal(previewed.status, 200, previewed.text);
    assert.equal((await read()).revision, w.revision);
    assert.equal((await request("/lines", payload({ mode: "batch", spec, digest: "stale" }))).status, 422);
    assert.ok(added.daily);
    await send({ mode: "batch", spec, digest: previewed.body.digest });
    assert.ok(w.plan.slots.some((l) => l.order === added.j));
    assert.ok(!w.live.slots.some((l) => l.order === added.j));
    await send({ mode: "discard" });

    // A native assignment opened outside the current draft invalidates the saved source.
    await send({ mode: "start" });
    await save(
      await createIntent(
        newOrder,
        planData({ plannedQuantity: "100", dates: { mode: "manual_fixed", startDate: today, endDate: today } }),
      ),
    );
    assert.equal((await request("/lines", payload({ mode: "save", note: "stale" }))).status, 409);
    w = await read();
    assert.equal(w.conflict, true);
    await send({ mode: "discard" });
    const additional = w.live.slots.find((l) => l.order === added.j)!;
    assert.equal(additional.q, 100);
    {
      const confirm = (action: string, completed: number, extra = {}) =>
        send({ mode: "feedback", input: { action, id: additional.id, date: today, completed, ...extra } });
      await confirm("start", 0);
      await confirm("progress", 90, { output: 90 });
      await confirm("finish", 90, { registered: 90 });
      assert.equal((await summary(newOrder)).completedQuantity, "90");
      assert.equal(pendingQty((await read()).live, added), 0);
      const closed = w.live.slots.find((l) => l.id === additional.id)!;
      assert.equal(closed.endDifference, 10);
      assert.equal(closed.shortClose, undefined);
      assert.equal((await summary(newOrder)).remainingQuantity, "0");
      assert.equal((await summary(newOrder)).outstandingPlannedQuantity, "0");
      assert.equal((await summary(a)).assignmentCount, 3);
    }
    const idleGroup = await resource("groups", {
      name: "合成待料组",
      enabled: true,
      remark: "",
      shortName: "组三",
      productionSiteId: site.id,
      sortOrder: 2,
    });
    const idleOrder = await order();
    await save(
      await createIntent(
        idleOrder,
        planData({
          executorId: idleGroup.id,
          plannedQuantity: "100",
          dates: { mode: "manual_fixed", startDate: today, endDate: today },
        }),
      ),
    );
    w = await read();
    const idleRow = w.rows.find((r) => r.oid === idleOrder)!;
    const idle = w.live.slots.find((l) => l.order === idleRow.j)!;
    await send({ mode: "feedback", input: { action: "start", id: idle.id, date: today, completed: 0 } });
    await send({ mode: "feedback", input: { action: "progress", id: idle.id, date: today, completed: 0, output: 0 } });
    await send({
      mode: "feedback",
      input: { action: "pause", id: idle.id, date: today, completed: 0, registered: 0, reason: "待料", details: "全单" },
    });
    assert.equal((await summary(idleOrder)).remainingQuantity, "100");
    assert.equal(pendingQty((await read()).live, idleRow), 100);
    const split = await order();
    const splitGroups: string[] = [];
    for (const i of [0, 1]) {
      const group = await resource("groups", {
        name: "分段组" + i, shortName: "分" + i, enabled: true, remark: "", productionSiteId: site.id, sortOrder: 3 + i,
      });
      splitGroups.push(group.id);
      await save(await createIntent(split, planData({
        plannedQuantity: i ? "30" : "50", executorId: group.id, dates: { mode: "manual_fixed", startDate: today, endDate: today },
      })));
    }
    w = await read();
    const splitRow = w.rows.find(x => x.oid === split)!;
    for (const [i, qty] of [48, 30].entries()) {
      const groupNo = w.live.groups.find(g => g.home === splitGroups[i])!.groupNo;
      const planned = w.live.slots.find(l => l.group === groupNo)!;
      const input = { date: today, id: planned.id };
      await send({ mode: "feedback", input: { ...input, action: "start", completed: 0 } });
      await send({ mode: "feedback", input: { ...input, action: "progress", completed: qty, output: qty } });
      await send({ mode: "feedback", input: { ...input, action: "finish", completed: qty, registered: qty } });
      const snap = await summary(split);
      assert.equal(snap.completedQuantity, i ? "78" : "48");
      assert.equal(snap.outstandingPlannedQuantity, i ? "0" : "30");
      assert.equal(snap.remainingQuantity, "20");
      assert.equal(snap.accountedQuantity, "80");
      assert.equal(pendingQty((await read()).live, splitRow), 20);
    }
    assert.deepEqual(errors, []);
  },
);
