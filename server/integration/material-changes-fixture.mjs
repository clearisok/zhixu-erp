import { startGroupFixture } from "./personal-groups-fixture.mjs";
import { projectFreight } from "../cargo/direct-freight.ts";
import { ownedContracts } from "../cargo/contract-scope.ts";
import { collectFacts, compareFacts } from "../cargo/change-facts.ts";
import { appendChanges } from "../cargo/change-store.ts";
import { digest } from "../cargo/demand-exceptions.ts";
import { demandView } from "../cargo/demand-model.ts";
import { TEAM_ROLES } from "../auth/team-roles.ts";
import { beijingDate } from "../ainuoke-source/sync-schedule.ts";

export async function changeFixture(t, ui = false) {
  const a = await startGroupFixture(t, ui);
  const { pool, feed, edition } = a;
  for (const [job, id] of [
    ["follow", "role-team-merchandising-manager"],
    ["planner", "role-team-material-manager"],
  ]) {
    const grants = TEAM_ROLES.find((x) => x.id === id).permissions;
    await pool.query(
      "INSERT INTO app_role_permissions SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING",
      ["drill-" + job, grants],
    );
  }
  const binding = digest("synthetic-scope");
  edition.changes = { binding, interrupted: () => false };
  const owners = await ownedContracts(pool);
  const today = beijingDate(Date.now());
  const at = (time) => new Date(today + "T" + time + ":00+08:00").toISOString();
  function frame(label, n) {
    const facts = collectFacts(label);
    const copy = structuredClone(feed);
    copy.materials.rows[0][copy.materials.fields.indexOf("rknum")] = n;
    const receipt = copy.ledgers[6086875];
    receipt.rows[0][receipt.fields.indexOf("Num")] = n;
    if (label !== "initial")
      copy.materials.rows[1][copy.materials.fields.indexOf("cgnum")] = 120;
    if (label === "latest") {
      for (const k of ["rkmxid", "rknum", "rkdh"])
        copy.materials.rows[2][copy.materials.fields.indexOf(k)] = null;
    }
    const snapshot = projectFreight(copy, edition.gps, facts.observe);
    edition.gps = snapshot;
    return facts.finish(snapshot, owners);
  }
  const base = frame("initial", 100),
    mid = frame("middle", 80),
    latest = frame("latest", 100);
  const events = [
    ...compareFacts(base, mid, "middle", at("09:05")),
    ...compareFacts(mid, latest, "latest", at("10:28")),
  ];
  await pool.query(
    "INSERT INTO material_change_heads(binding,publication,captured_at,baseline,initial) VALUES($1,$1,now(),'x',false)",
    [binding],
  );
  await appendChanges(pool, binding, events);
  const key = demandView([], []).project(edition.gps.orders[0], a.primary)[0]
    .demand.key;
  return { ...a, binding, events, key, at };
}
