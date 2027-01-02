import { join } from "node:path";
import { hash, sourceUuidValid } from "../ainuoke-source/contract.js";
import { validateOrderBatch } from "../ainuoke-source/next-order-batch.js";
import { previewCatalog } from "../ainuoke-source/catalog.js";
import {
  checkDirectoryScope,
  type OriginGrant,
} from "../ainuoke-source/edge-policy.js";
import { selectMaterials } from "../ainuoke-source/material-selection.js";
import {
  verifyOwnership,
  type LiveState,
  type MaterialTrial,
} from "../ainuoke-source/material-trial.js";
import { reconcile } from "../ainuoke-source/material-reconciliation.js";
import { materialIndex, trackingIndex } from "../cargo/next-materials.js";
import {
  materialFeed,
  publicationScope,
} from "../local-edition/material-feed.js";
import {
  pendingIdentities, directoryReview, inactiveIds,
  declaredNumbers,
  validateDataset,
  type Directory,
  type Freight,
} from "../local-edition/direct-sync.js";
import { domesticEnabled } from "../local-edition/issue-evidence.js";
import { verifyFreightDirectory } from "../local-edition/freight-isolation.js";
import { validateSchedule } from "../local-edition/next-schedule.js";
import { atomic, current, ensure, read } from "./files.js";
import { pointers, unpack, type Header, type Publication } from "./batch.js";

const serialized = (v: unknown) => hash(JSON.parse(JSON.stringify(v)));
function instant(at: string) {
  const t = Date.parse(at);
  ensure(Number.isFinite(t) && t <= Date.now() + 30000, "edge_clock");
  return t;
}

export function validateMaterialState(
  state: LiveState,
  previous: LiveState,
  scope: MaterialTrial,
  directory: Directory,
  binding?: string,
) {
  ensure(
    state.scope === hash(["next-material.v1", scope]) &&
      state.scope === previous.scope &&
      instant(state.checkedAt) >= instant(previous.checkedAt),
    "edge_stale_material",
  );
  const selected = selectMaterials(
    directory.bundle.discoveryAfter.flatMap((p) => p.rows.map((r) => r.values)),
    scope.owner,
    previous.known,
    false,
    true,
  );
  const inactive = new Set(directory.withdrawn);
  if (inactive.size) {
    ensure(binding, "edge_pending");
    selected.active = selected.active.filter(t => !inactive.has(hash([binding, "id", t.sourceId])));
  }
  ensure(
    hash(state.active) === hash(selected.active) &&
      state.review === selected.review + directoryReview(directory),
    "edge_material_scope",
  );
  const known = new Map(previous.known.map((t) => [t.sourceId, t]));
  const active = new Set<string>();
  for (const t of selected.active) {
    known.set(t.sourceId, t);
    active.add(t.sourceId);
  }
  ensure(
    hash([...known.values()]) === hash(state.known),
    "edge_material_identity",
  );
  for (const [id, prior] of previous.results) {
    const next = state.results.get(id);
    ensure(
      next && instant(next.attemptedAt) >= instant(prior.attemptedAt),
      "edge_history_loss",
    );
    if (!active.has(id) || next.attemptedAt === prior.attemptedAt)
      ensure(hash(prior) === hash(next), "edge_history_changed");
    if (prior.lastGood) {
      const good = next.lastGood;
      ensure(
        good && instant(good.at) >= instant(prior.lastGood.at),
        "edge_last_good",
      );
      if (next.problem || good.at === prior.lastGood.at)
        ensure(hash(good) === hash(prior.lastGood), "edge_last_good");
    }
  }
  for (const [id, r] of state.results) {
    const t = known.get(id);
    ensure(
      t &&
        (previous.results.has(id) || active.has(id)) &&
        instant(r.attemptedAt) > 0,
    );
    if (r.lastGood) {
      const view = r.lastGood.view;
      const prior = previous.results.get(id)?.lastGood;
      if (!prior || r.lastGood.at !== prior.at) {
        const expected = reconcile(prior, r.lastGood);
        ensure(
          serialized(r.lastGood.reconciliation ?? null) === serialized(expected ?? null),
          "edge_missing_demand",
        );
      }
      ensure(
        view.order.salesContractNo === t.contract &&
          view.rows.length > 0 &&
          instant(r.lastGood.at) > 0 &&
          view.rows.every((row) => row.demand.salesContractNo === t.contract),
        "edge_material_contract",
      );
    }
  }
  verifyOwnership(state.results);
}

export async function accept(
  root: string,
  install: string,
  scope: MaterialTrial,
  grant: OriginGrant,
  h: Header,
  p: Publication,
) {
  const feed = materialFeed(root, install, scope);
  ensure(feed.binding === grant.binding && h.channel === p.channel);
  ensure(
    (await current(join(root, pointers.directory))) === h.directory,
    "edge_directory_moved",
  );
  const { envelope: x, meta, value } = await unpack(p);
  if (p.channel === "paused") {
    ensure(
      typeof x.code === "string" &&
        /^[a-z0-9_]{3,80}$/.test(x.code) &&
        instant(x.at) > 0,
    );
    return;
  }
  ensure((meta ?? x.round ?? x).binding === feed.binding, "edge_wrong_site");
  switch (p.channel) {
    case "schedule": {
      ensure(hash([feed.binding, validateSchedule(x.plan)]) === x.digest);
      const previous = await feed.loadSchedule();
      for (const key of ["directory", "material", "freight"] as const) {
        const last = previous?.[key].observation?.lastSuccessAt;
        if (last)
          ensure(
            instant(x.plan[key].observation?.lastSuccessAt) >= instant(last),
            "edge_stale_schedule",
          );
      }
      return;
    }
    case "defer":
      ensure(
        Number.isSafeInteger(x.until) &&
          x.until > 0 &&
          x.until <= h.created + 1800000 &&
          /^[a-z0-9_]{3,80}$/.test(x.code),
      );
      return;
    case "round": {
      const tip = await feed.freight.manifest();
      const last = h.parent
        ? JSON.parse(
            (await read(join(root, pointers.round), 65536, true)).toString(),
          ).round
        : undefined;
      const r = x.round;
      ensure(
        hash(r) === x.hash &&
          sourceUuidValid(r.id) &&
          Number.isSafeInteger(r.sequence) &&
          Number.isSafeInteger(r.start) &&
          r.start <= h.created &&
          r.previous === (tip.meta.link ? tip.hash : null),
        "edge_round",
      );
      if (r.failed)
        ensure(
          last && !last.failed && hash({ ...last, failed: true }) === x.hash,
        );
      else
        ensure(
          r.sequence ===
            1 +
              Math.max(tip.meta.link?.round.sequence ?? 0, last?.sequence ?? 0),
        );
      return;
    }
    case "directory": {
      const next = value as Directory;
      // Validate expiry in transit against the authenticated creation time.
      // Never adopt an expired packet or relax the application freshness gate.
      const checked = await previewCatalog(next.bundle, h.created);
      const prev = await feed.directory.load();
      ensure(
        checked.rows.length &&
          prev &&
          sourceUuidValid(next.requestId) &&
          next.requestId !== prev.value.requestId,
      );
      checkDirectoryScope(grant, next.bundle);
      if (next.orders !== undefined) {
        ensure(
          grant.phase === "live" &&
            process.env.WEAVEOPS_NEXT_ORDER_DETAILS === "1",
          "edge_orders_disabled",
        );
        validateOrderBatch(next.orders, checked, h.created);
      }
      const priorTime = instant(
        prev.value.bundle.discoveryAfter.at(-1)!.fetchedAt,
      );
      ensure(
        instant(checked.capturedAt) > priorTime &&
          h.created - instant(checked.bundle.discoveryBefore[0].fetchedAt) <
            540000,
        "edge_stale_directory",
      );
      const pending = pendingIdentities(checked, feed.binding, prev.value);
      // Permit an old sender only until the first upgraded directory.
      ensure(
        hash(next.pending) === hash(pending) &&
          (next.withdrawn === undefined && prev.value.withdrawn === undefined ||
           hash(next.withdrawn) === hash(inactiveIds(checked, feed.binding, pending, prev.value))),
        "edge_pending",
      );
      ensure(
        Date.now() - instant(checked.bundle.discoveryBefore[0].fetchedAt) <
          540000,
        "edge_transit_expired",
      );
      return;
    }
    case "freight": {
      const f = value as Freight;
      const d = await feed.directory.load(),
        tip = await feed.freight.load();
      const link = meta.link;
      const journal = JSON.parse(
        (await read(join(root, pointers.round), 65536, true)).toString(),
      );
      ensure(
        d &&
          tip &&
          link &&
          link.directory === d.key &&
          link.request === f.requestId &&
          link.scope === publicationScope(f) &&
          hash(link.round) === journal.hash &&
          !link.round.failed &&
          link.round.previous === (tip.link ? tip.key : null) &&
          Number.isSafeInteger(link.checked) &&
          instant(f.at) >= link.checked &&
          instant(f.at) > instant(tip.value.at),
        "edge_freight_link",
      );
      ensure(domesticEnabled() === (f.materials.issues !== undefined), "edge_issue_version");
      await verifyFreightDirectory(d.value, f, link.checked);
      validateDataset(f.materials, "6087051");
      validateDataset(f.invoices, "6087119");
      declaredNumbers(f.declarations);
      const expected = ["6086257", "6086259", "6086875", "6086354", "6086930"];
      if (
        f.materials.rows.some(
          (r) => r[f.materials.fields.indexOf("SupplyType")] === "厂供",
        )
      )
        expected.push("6087047");
      ensure(
        f.ledgers &&
          hash(Object.keys(f.ledgers).sort()) === hash(expected.sort()),
        "edge_ledger_set",
      );
      for (const id of expected) validateDataset(f.ledgers[id], id);
      return;
    }
    case "material": {
      const previous = await feed.previous(),
        d = await feed.directory.load();
      ensure(previous && d && Array.isArray(value.results));
      const state: LiveState = { ...value, results: new Map(value.results) };
      ensure(state.results.size === value.results.length);
      validateMaterialState(state, previous, scope, d.value, feed.binding);
      ensure(
        hash(meta.index) === serialized(materialIndex(state)) &&
          hash(meta.tracking) === serialized(trackingIndex(state)),
        "edge_index",
      );
      return;
    }
  }
}

// Only allow the fixed feed filenames. The body and historical manifest are
// durable before a reader can see the new pointer. Replaying a torn commit
// can finish an immutable write but can never replace it with different bytes.
export async function publish(
  root: string,
  p: Publication,
  fence: () => Promise<void>,
  history = true,
) {
  const { envelope, meta } = await unpack(p);
  if (meta && p.body)
    await atomic(
      join(root, meta.file),
      p.body,
      p.channel === "material" ? 0o600 : 0o640,
      true,
    );
  if (history && ["directory", "freight", "round"].includes(p.channel)) {
    ensure(
      /^[0-9a-f]{64}$/.test(envelope.hash) &&
        hash(meta ?? envelope.round) === envelope.hash,
    );
    await atomic(
      join(root, "next-publication-" + envelope.hash + ".json"),
      p.pointer,
      0o640,
      true,
    );
  }
  await fence();
  const mode = ["schedule", "defer", "paused"].includes(p.channel)
    ? 0o600
    : 0o640;
  await atomic(join(root, pointers[p.channel]), p.pointer, mode);
}
