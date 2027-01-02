import assert from "node:assert/strict";
import { spawn, type SpawnOptions } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { SourceError } from "../ainuoke-source/contract.js";
import { validateMaterialCapture } from "../ainuoke-source/material-recapture.js";
import { createSessionCollector } from "../ainuoke-source/session-collector.js";
import { acknowledgement, consumed } from "../edge/consumption.js";
import { prepareFreight } from "../local-edition/direct-sync.js";
import { verifiedIssues } from "../local-edition/issue-evidence.js";
import { edgeFixture } from "./edge-fixture.js";
import { selectedConfig } from "./selected-source-fixture.js";

const flag = "WEAVEOPS_NEXT_DOMESTIC_ISSUES";
const cfg = { ...selectedConfig, operatorUsername: "next-material", materialReport: "6087051" as const };
const discovery = { mode: "catalog-discovery" as const, contracts: [] as [] };

// Real session, SDK and IPC. A disconnected in-memory ERP enforces that all
// original reports received both passes before the first supplemental attempt.
const start = (mode: string) =>
  createSessionCollector(((exe: string, _args: string[], opts: SpawnOptions) =>
    spawn(exe, ["-B", "-c", `
import json, os
from http.client import IncompleteRead
from collections import Counter
from unittest.mock import patch
from tests.selected_source_fixture import FakeSelectedTransport
from ainuoke_bridge.session_worker import main
from ainuoke_bridge.next_issues import DOMESTIC
from ainuoke_bridge.ainuoke_client import AuthExpiredError
mode = ${JSON.stringify(mode)}
seen = Counter()
class Offline(FakeSelectedTransport):
    def request(self, **args):
        report = args["body"].get("reportId")
        if not report or report == 6086103:
            return super().request(**args)
        seen[report] += 1
        rows = [dict(id=1, ExpContractNo="SYN-SALES-1", xshth="SYN-SALES-1",
                     InsideOrderNo="SYN-IN-1", BillNo="D", InvoiceNo="I", ckbillno="O")]
        if report == 6087051:
            rows[0].update(ExpContractID=1, insideorderno="SYN-IN-1", styleno="SYN-STYLE-1",
                           lx="辅料", SupplyType="厂供", CnName="N", CnColor="red", QtyUnit="m",
                           cgmxid=21, rkmxid=22, ckmxid=32, ckdh="O", ckrq="2026-01-02",
                           cgdh="P", rkdh="R", OutStoreNum=10, ckhdyc=11)
        if report == 6086930 and mode == "primary":
            rows = []
        if report == 6086356:
            assert all(seen[r] == 2 for r in (6087051,6087119,6086020,6086257,6086259,6087047,6086875,6086354,6086930))
            assert mode != "disabled"
            if mode == "close":
                os._exit(1)
            if mode == "partial":
                raise IncompleteRead(b"cut")
            if mode == "timeout":
                raise TimeoutError()
            if mode == "auth":
                raise AuthExpiredError("auth_expired")
            rows = [dict(id=32, InsideOrderNo="SYN-IN-1", StyleNo="SYN-STYLE-1", BillNo="O",
                         FDate="20260102" if mode == "invalid" else "2026-01-02", InStoreNo="R", PurContractNo="P", Status="生效",
                         CnName="N", CnColor="red", Num=10, num_dyc=1, TotalNum=11, QtyUnit="m", CKType=DOMESTIC)]
        body = "{}" if mode == "truncated" and report == 6086356 else json.dumps({"rows":rows})
        return dict(reObj={"isOk":True}, reportId=report, dataCount=len(rows), pageIndex=0, pageSize=0, dataList=body)
fake = Offline(total=14)
with patch("socket.socket.connect", side_effect=AssertionError), \\
     patch("ainuoke_bridge.reliable_capture.ProtectedTransport", return_value=fake), \\
     patch("ainuoke_bridge.next_ledger.ProtectedTransport", return_value=fake), \\
     patch("ainuoke_bridge.next_logistics.ProtectedTransport", return_value=fake), \\
     patch("ainuoke_bridge.next_issue_stage.ProtectedTransport", return_value=fake):
    raise SystemExit(main())
`], opts)) as typeof spawn);

test("post-ledger evidence failures publish only the current, complete freight and are acknowledged", async (t) => {
  const saved = process.env[flag];
  t.after(() => {
    if (saved === undefined) delete process.env[flag];
    else process.env[flag] = saved;
  });
  const f = await edgeFixture(t);
  const feed = f.writer();
  const observe = acknowledgement(f.receipts, f.grant.binding);
  for (const mode of ["ok", "stale", "watchdog", "timeout", "truncated", "partial", "invalid", "close", "disabled", "primary", "lease", "auth"]) {
    process.env[flag] = mode === "disabled" ? "0" : "1";
    const original = start(mode);
    const key = randomUUID();
    const before = (await f.remote.freight.load())!;
    let tail = false;
    const owner: typeof original = {
      ...original,
      async collect(c, r, o) {
        if (o?.nextIssues) {
          tail = true;
          if (mode === "lease") throw new SourceError("edge_lease_lost");
          if (mode === "stale") return { logistics: { issues: before.value.materials.issues } };
          if (mode === "watchdog") throw new SourceError("source_timeout");
        }
        return original.collect(c, r, o);
      },
    };
    try {
      const raw = await owner.collect(cfg, discovery, { capturePolicy: "integrity-v2", nextWindow: key });
      const { capture } = await validateMaterialCapture(raw, cfg, discovery, Date.now(), true, { key });
      assert(capture.mode === "catalog-discovery" && "integrity" in capture);
      await feed.beginRound();
      const prepared = await prepareFreight(capture.bundle, feed, cfg, owner, async () => {}, true);
      if (mode === "auth" || mode === "lease" || mode === "stale") {
        const failure = { auth: /auth_expired/, lease: /edge_lease_lost/, stale: /source_scope_mismatch/ };
        await assert.rejects(prepared.collect(), failure[mode]);
      } else {
        const result = await prepared.collect();
        if (mode === "primary") assert.equal(result.problem, "logistics_ledger_empty");
        else assert.ok(result.at);
      }
      await feed.endRound();
      const frame = (await f.remote.freight.load())!;
      assert.equal(tail, !["primary", "disabled"].includes(mode));
      if (["primary", "auth", "lease", "stale"].includes(mode)) {
        assert.equal(frame.key, before.key);
        continue;
      }
      assert.notEqual(frame.key, before.key);
      assert.notEqual(frame.value.requestId, before.value.requestId);
      assert.equal(Object.keys(frame.value.ledgers!).length, 6);
      assert.equal(frame.value.materials.rows.length, 1);
      assert.equal(verifiedIssues(frame.value).size, mode === "ok" ? 1 : 0);
      if (mode === "disabled") assert.equal(frame.value.materials.issues, undefined);
      else assert.equal(frame.value.materials.issues?.requestId, frame.value.requestId);
      const pointer = await readFile(join(f.target, "next-declared-freight.json"));
      const body = await readFile(join(f.target, JSON.parse(pointer.toString()).meta.file));
      await observe(undefined, frame.key, "test");
      assert(await consumed(f.receipts, f.grant.binding, { channel: "freight", pointer, body }, process.getuid!()));
    } finally {
      original.close();
    }
  }
});
