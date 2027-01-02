import { join, basename } from "node:path";
import { readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { hash } from "../ainuoke-source/contract.js";
import { previewCatalog } from "../ainuoke-source/catalog.js";
import {
  checkDirectoryScope,
  type OriginGrant,
} from "../ainuoke-source/edge-policy.js";
import type { CollectorConfig } from "../ainuoke-source/collector.js";
import { validateMaterialCapture } from "../ainuoke-source/material-recapture.js";
import {
  projectTrialMaterials,
  type LiveState,
} from "../ainuoke-source/material-trial.js";
import type { createSessionCollector } from "../ainuoke-source/session-collector.js";
import type { NextWindow } from "../ainuoke-source/next-directory.js";
import {
  pendingIdentities,
  type Directory,
} from "../local-edition/direct-sync.js";
import type { materialFeed } from "../local-edition/material-feed.js";
import { publish } from "./accept.js";
import { pointers, unpack, type Channel, type Publication } from "./batch.js";
import { ensure, limit, optional, read, seal, unseal } from "./files.js";

type Feed = ReturnType<typeof materialFeed>;
export async function snapshot(root: string, feed: Feed) {
  ensure(!(await optional(join(root, pointers.paused), 4096)), "edge_paused");
  const copies: Publication[] = [];
  for (const channel of Object.keys(pointers) as Channel[]) {
    const pointer = await optional(join(root, pointers[channel]), limit, true);
    if (!pointer) {
      ensure(
        ["round", "defer", "paused"].includes(channel),
        "edge_missing_seed",
      );
      continue;
    }
    const x = JSON.parse(pointer.toString());
    const file = (x.manifest ?? x.meta)?.file;
    if (file) ensure(basename(file) === file && /^[a-z0-9.-]+\.gz$/.test(file));
    const body = file ? await read(join(root, file), limit, true) : undefined;
    const p = { channel, pointer, body };
    const { meta, envelope } = await unpack(p);
    ensure(
      (meta ?? envelope.round ?? envelope).binding === feed.binding &&
        channel !== "paused",
    );
    copies.push(p);
  }
  ensure(
    (await feed.previous()) &&
      (await feed.directory.load()) &&
      (await feed.freight.load()) &&
      (await feed.loadSchedule()),
  );
  await feed.deferredUntil();
  for (const p of copies)
    ensure(
      (await read(join(root, pointers[p.channel]), limit, true)).equals(
        p.pointer,
      ),
      "edge_seed_moved",
    );
  return copies;
}

export function packageSeed(
  key: Buffer,
  binding: string,
  copies: Publication[],
) {
  const records = copies.map((p) => [
    p.channel,
    p.pointer.toString("base64"),
    p.body?.toString("base64") ?? null,
  ]);
  return seal(
    key,
    binding,
    Buffer.from(JSON.stringify({ at: Date.now(), records })),
  );
}
export async function restoreSeed(
  data: Buffer,
  key: Buffer,
  root: string,
  feed: Feed,
  now = Date.now(),
) {
  const { at, records } = JSON.parse(
    unseal(key, feed.binding, data).toString(),
  );
  ensure(
    Number.isSafeInteger(at) &&
      at <= now + 10000 &&
      now - at < 1800000 &&
      Array.isArray(records) &&
      records.length <= 6 &&
      new Set(records.map((r) => r[0])).size === records.length &&
      !(await readdir(root)).length,
    "edge_seed",
  );
  for (const [channel, ptr, body] of records) {
    ensure(Object.hasOwn(pointers, channel) && channel !== "paused");
    await publish(
      root,
      {
        channel,
        pointer: Buffer.from(ptr, "base64"),
        body: body ? Buffer.from(body, "base64") : undefined,
      },
      async () => {},
      false,
    );
  }
  return snapshot(root, feed);
}
export async function compare(
  grant: OriginGrant,
  prior: Directory,
  next: Directory,
  now = Date.now(),
) {
  checkDirectoryScope(grant, prior.bundle);
  checkDirectoryScope(grant, next.bundle);
  const prev = await previewCatalog(
    prior.bundle,
    Date.parse(prior.bundle.discoveryAfter.at(-1)!.fetchedAt),
  );
  const current = await previewCatalog(next.bundle, now);
  const pending = pendingIdentities(current, grant.binding, prior);
  ensure(
    prev.rows.length &&
      Date.parse(current.capturedAt) > Date.parse(prev.capturedAt) &&
      current.rows.length === prev.rows.length &&
      !pending.length &&
      !prior.pending?.length &&
      !next.pending?.length &&
      current.contentHash === prev.contentHash,
    "edge_directory_difference",
  );
  return {
    count: current.rows.length,
    content: current.contentHash,
    at: current.capturedAt,
  };
}
function sample(previous: LiveState) {
  const choices = previous.active
    .flatMap((t) => {
      const r = previous.results.get(t.sourceId);
      if (!r?.lastGood || r.problem || r.lastGood.reconciliation?.held.length) return [];
      const rows = r.lastGood.view.rows;
      if (
        !rows.length ||
        rows.length > 40 ||
        rows.some((row) => row.purchases.length || row.inbounds.length)
      )
        return [];
      return [{ t, view: r.lastGood.view }];
    })
    .sort((a, b) => a.view.rows.length - b.view.rows.length);
  return choices[0];
}
export async function probe(
  grant: OriginGrant,
  feed: Feed,
  cfg: CollectorConfig,
  owner: ReturnType<typeof createSessionCollector>,
  check: () => Promise<void>,
) {
  ensure(grant.phase === "verify" && grant.binding === feed.binding);
  const prior = await feed.directory.load(),
    previous = await feed.previous();
  ensure(prior && previous);
  const example = sample(previous);
  ensure(example, "edge_sample_required");
  const window: NextWindow = { key: randomUUID() };
  const request = { mode: "catalog-discovery" as const, contracts: [] as [] };
  const options = {
    capturePolicy: "integrity-v2" as const,
    nextWindow: window.key,
  };
  await check();
  const raw = await owner.collect(cfg, request, options);
  const { capture } = await validateMaterialCapture(
    raw,
    cfg,
    request,
    Date.now(),
    true,
    window,
  );
  ensure(
    capture.mode === "catalog-discovery" &&
      "integrity" in capture &&
      capture.integrity,
  );
  window.directory = capture.preview;
  const next: Directory = {
    requestId: randomUUID(),
    bundle: capture.bundle,
    pending: [],
  };
  const match = await compare(grant, prior.value, next);
  let detail: string | null = null;
  if (example) {
    const { t, view } = example;
    const one = { mode: "catalog-contracts" as const, contracts: [t.contract] };
    await check();
    const data = (await owner.collect(cfg, one, {
      ...options,
      nextDemands: true,
    })) as Record<string, unknown>;
    const checked = { ...data };
    delete checked.nextDemands;
    const { capture: c } = await validateMaterialCapture(
      checked,
      cfg,
      one,
      Date.now(),
      true,
      window,
    );
    ensure(c.mode === "catalog-contracts" && "integrity" in c && c.integrity);
    const result = c.contracts[t.contract];
    ensure(result && !("code" in result), "edge_sample_failed");
    const current = result.materials.rows[0];
    const actual = projectTrialMaterials(
      t,
      {
        styleNo: current.order.styleNo,
        insideOrderNo: current.order.insideOrderNo ?? "",
      },
      current.pages,
      true,
    );
    const summary = (v: typeof view) =>
      hash(
        JSON.parse(
          JSON.stringify([
            v.order,
            v.rows
              .map((row) => [
                row.demand,
                row.purchased,
                row.inbound,
                row.shipped,
                row.outbound,
              ])
              .sort((a, b) => hash(a).localeCompare(hash(b))),
          ]),
        ),
      );
    detail = summary(actual);
    ensure(detail === summary(view), "edge_sample_difference");
  }
  await check();
  return {
    next,
    match,
    detail,
    prior: prior.key,
    physical: grant.physical,
    logical: grant.logical,
    authority: grant.authorityEvidence,
    epoch: grant.epoch,
    source: grant.sourceKey,
    binding: grant.binding,
  };
}
export type Evidence = Awaited<ReturnType<typeof probe>>;
export async function validateEvidence(
  grant: OriginGrant,
  proof: Evidence,
  feed: Feed,
) {
  ensure(
    grant.phase === "live" &&
      hash(proof) === grant.comparisonEvidence &&
      proof.physical === grant.physical &&
      proof.logical === grant.logical &&
      proof.authority === grant.authorityEvidence &&
      proof.source === grant.sourceKey &&
      proof.epoch + 1 === grant.epoch &&
      proof.binding === feed.binding,
    "edge_proof",
  );
  const prior = await feed.directory.load();
  ensure(prior && prior.key === proof.prior, "edge_proof_parent");
  ensure(
    hash(await compare(grant, prior.value, proof.next)) === hash(proof.match),
    "edge_proof",
  );
}
