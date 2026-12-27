// Offline, fixed-path reader for the user's installed macOS edition. pg_restore
// only renders COPY text for allowlisted tables to stdout. No SQL is executed.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  lstatSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { loadGpsSnapshot } from "../server/cargo/gps-source.ts";
import { verifyGpsPhases } from "../server/cargo/gps-view.ts";
import { buildCatalog } from "./local-catalog.ts";

const allow = {
  sales_orders: ["id", "creation_source", "lifecycle_state"],
  sales_order_source_links: [
    "sales_order_id",
    "external_id",
    "sales_contract_no",
    "source_system",
    "source_entity_type",
  ],
  ainuoke_sales_order_contract_mirrors: [
    "sales_order_id",
    "source_id",
    "sales_contract_no",
    "inside_order_no",
    "contract_delivery_date",
    "style_no",
    "brand_name_snapshot",
    "quantity",
  ],
  ainuoke_sales_order_color_mirrors: [
    "sales_order_id",
    "color_name",
    "quantity",
    "delivery_date",
  ],
  ainuoke_catalog_entries: [
    "source_id",
    "sales_contract_no",
    "visible",
    "source_lifecycle_state",
  ],
  ainuoke_material_order_heads: ["sales_order_id", "last_error_code", "run_id"],
  production_calendars: ["enabled", "working_weekdays"],
} as const;
export type Table = keyof typeof allow;
export type DataRows = {
  [K in Table]: Array<Record<(typeof allow)[K][number], string | null>>;
};
function ensure(ok: unknown): asserts ok {
  if (!ok) throw Error("本机快照身份、校验或结构不匹配，已停止读取");
}
// Fail closed on unexpected COPY variants. Never print archive rows or stderr.
export function copyRows(raw: string, table: Table, expected: number) {
  const prefix = "COPY public." + table + " (";
  const lines = raw.split("\n");
  const start = lines.findIndex((l) => l.startsWith(prefix));
  ensure(start >= 0 && lines[start].endsWith(") FROM stdin;"));
  const keys = lines[start]
    .slice(prefix.length, -") FROM stdin;".length)
    .split(", ");
  const selected = allow[table].map((k) => [k, keys.indexOf(k)] as const);
  ensure(
    selected.every(([, i]) => i >= 0) && new Set(keys).size === keys.length,
  );
  const end = lines.indexOf("\\.", start + 1);
  ensure(end === start + 1 + expected);
  return lines.slice(start + 1, end).map((line) => {
    const values = line.split("\t");
    ensure(values.length === keys.length);
    return Object.fromEntries(
      selected.map(([key, i]) => {
        const val = values[i];
        if (val === "\\N") return [key, null];
        ensure(!/\\(?![\\nrtbfv])/.test(val.replaceAll("\\\\", "")));
        return [
          key,
          val.replace(
            /\\([\\nrtbfv])/g,
            (_, c: string) =>
              ({
                "\\": "\\",
                n: "\n",
                r: "\r",
                t: "\t",
                b: "\b",
                f: "\f",
                v: "\v",
              })[c]!,
          ),
        ];
      }),
    );
  });
}

function privateFile(path: string) {
  const info = lstatSync(path);
  ensure(
    info.isFile() &&
      info.uid === process.getuid?.() &&
      (info.mode & 0o077) === 0 &&
      realpathSync(path) === path,
  );
  return path;
}
function meta(path: string) {
  return JSON.parse(readFileSync(privateFile(path), "utf8"));
}
async function digest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(privateFile(path)))
    hash.update(chunk);
  return hash.digest("hex");
}

export async function loadLocalSource() {
  const home = join(
    homedir(),
    "Library/Application Support/WeaveOps/Local-20261222",
  );
  const edition = join(home, "edition"),
    archive = join(home, "snapshots/source-20261221T161524Z");
  const marker = meta(join(edition, "ready.json")),
    record = meta(join(edition, "restored.json"));
  const path = join(archive, "snapshot.json"),
    manifest = meta(path);
  const dump = join(archive, "database.dump");
  ensure(
    manifest.format === "weaveops-private-copy-v1" &&
      manifest.when === marker.when &&
      record.at === marker.when &&
      marker.manifest === record.journal &&
      marker.manifest === (await digest(path)) &&
      marker.manifest ===
        readFileSync(privateFile(join(archive, "COMPLETE")), "utf8").trim() &&
      manifest.digests["database.dump"] === (await digest(dump)),
  );
  const gps = verifyGpsPhases(await loadGpsSnapshot(edition, marker.gps));
  ensure(gps.day === "2026-12-22" && marker.when.slice(0, 10) === "2026-12-21");
  const counts = new Map<string, number>(
    manifest.tables.map(([table, count]: [string, number]) => [table, count]),
  );
  // This source predates any re-attributions or live production assignments.
  // Never silently reinterpret newer ownership, calendars or a running plan.
  for (const k of [
    "sales_order_attribution_members",
    "sales_order_attribution_heads",
    "production_schedule_assignments",
    "production_calendar_exceptions",
  ])
    ensure(counts.get(k) === 0);
  const pg = privateFile(join(home, "runtime/client/pginstall/bin/pg_restore"));
  const rows = Object.fromEntries(
    (Object.keys(allow) as Table[]).map((table) => {
      const count = counts.get(table);
      ensure(count !== undefined && count > 0);
      const data = execFileSync(
        pg,
        ["--data-only", "--file=-", "--table=" + table, dump],
        {
          encoding: "utf8",
          timeout: 15000,
          maxBuffer: 32 * 1024 * 1024,
          env: { LANG: "C", NODE_ENV: "production" },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      return [table, copyRows(data, table, count)];
    }),
  ) as DataRows;
  return buildCatalog(rows, gps, marker.when, marker.manifest + marker.gps);
}
