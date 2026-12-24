import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import type { Pool } from "pg";
import {
  checkMaterialTrial,
  matchesTrialEntry,
} from "../ainuoke-source/material-trial.js";

// Opt-in only on the isolated Next runtime. Only server-owned pins survive
// preflight. No names, discovery rows or source parameters go to the browser.
export async function loadMaterialScope(
  root: string,
  db: Pool,
  sourceKey: string,
  fingerprint: string,
  direct = false,
) {
  const file = await open(
    join(root, "material-trial.private.json"),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await file.stat();
    if (
      !info.isFile() ||
      info.size > 32768 ||
      info.uid !== process.getuid?.() ||
      info.mode & 0o077
    )
      throw Error("invalid_trial_file");
    const trial = checkMaterialTrial(
      JSON.parse(await file.readFile("utf8")),
      sourceKey,
      fingerprint,
    );
    if (direct) {
      // A moving directory may change the pinned installation cohort's dates
      // and personnel. Preserve the immutable source + contract pair check.
      const matches = await db.query(
        `SELECT e.source_id,e.sales_contract_no FROM ainuoke_catalog_entries e
        JOIN ainuoke_source_profiles p ON p.source_key=e.source_key AND p.enabled
        WHERE e.source_key=$1 AND p.account_fingerprint=$2 AND e.source_id=ANY($3::text[])`,
        [sourceKey, fingerprint, trial.contracts.map((t) => t.sourceId)],
      );
      if (
        !trial.contracts.every((t) =>
          matches.rows.some(
            (r) =>
              r.source_id === t.sourceId && r.sales_contract_no === t.contract,
          ),
        )
      )
        throw Error("invalid_trial_binding");
      return trial;
    }
    const { rows } = await db.query<{ entry: Record<string, unknown> }>(
      `
      SELECT r->'values' AS entry
      FROM ainuoke_catalog_entries e
      JOIN ainuoke_catalog_runs run ON run.id=e.observed_run_id AND run.source_key=e.source_key
      JOIN ainuoke_catalog_capture_evidence d ON d.id=run.capture_evidence_id AND d.source_key=e.source_key
        AND run.account_fingerprint=d.account_fingerprint
      CROSS JOIN LATERAL jsonb_array_elements(d.directory->'discoveryAfter') p
      JOIN ainuoke_catalog_evidence_chunks c ON c.source_key=e.source_key AND c.content_hash=p->>'rowsHash'
      CROSS JOIN LATERAL jsonb_array_elements(c.rows) r
      WHERE e.visible AND e.source_key=$1 AND d.account_fingerprint=$2 AND e.source_id=ANY($3::text[])
        AND r#>>'{values,id}'=e.source_id AND r#>>'{values,BillNo}'=e.sales_contract_no
        AND e.delivery_date=left(r#>>'{values,DeliveryDate}',10)
    `,
      [sourceKey, fingerprint, trial.contracts.map((c) => c.sourceId)],
    );
    if (
      rows.length !== trial.contracts.length ||
      !trial.contracts.every((t) =>
        rows.some((r) => matchesTrialEntry(t, trial.owner, r.entry)),
      )
    )
      throw Error("trial_directory_changed");
    return trial;
  } finally {
    await file.close();
  }
}

export async function loadMaterialTrial(
  ...args: Parameters<typeof loadMaterialScope>
) {
  return (await loadMaterialScope(...args)).contracts;
}
