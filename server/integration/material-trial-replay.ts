import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import type { AinuokeReportSnapshot } from "../../features/ainuoke-api/model/ainuoke-api.js";
import type { createSessionCollector } from "../ainuoke-source/session-collector.js";
import { selectedConfig } from "./selected-source-fixture.js";

export const replayConfig = {
  ...selectedConfig,
  materialReport: "6087051" as const,
};
export type Archive = {
  entry: Record<string, unknown>;
  pages: AinuokeReportSnapshot[];
};

// Test boundary only. The bridge and validator exercise the production protocol.
// Both reads use the same frozen input, so this cannot attest upstream freshness.
export function archiveOwner(
  archives: Archive[],
): Pick<ReturnType<typeof createSessionCollector>, "collect"> {
  return {
    async collect(config, request, options) {
      if (
        config.baseUrl !== replayConfig.baseUrl ||
        config.username !== replayConfig.username ||
        config.password !== replayConfig.password ||
        options?.capturePolicy !== "integrity-v2" ||
        (request.mode !== "catalog-discovery" &&
          request.mode !== "catalog-contracts")
      )
        throw Error("untrusted_replay_request");
      const reports = new Map<
        string,
        {
          id: string;
          target: string;
          rows: unknown[];
          total: number;
          page: number;
        }
      >();
      for (const item of archives.filter(
        (r) =>
          request.mode === "catalog-contracts" &&
          request.contracts.includes(String(r.entry.BillNo)),
      )) {
        for (const p of item.pages) {
          const query = p.queryContext as Record<string, string>;
          const target = query.salesContractNo ?? query.insideOrderNo;
          const key = JSON.stringify([p.reportId, target]);
          const report = reports.get(key) ?? {
            id: p.reportId,
            target,
            rows: [],
            total: p.total,
            page: 0,
          };
          if (
            !target ||
            p.total !== report.total ||
            p.page !== ++report.page ||
            p.rows.length !== Math.min(p.pageSize, p.total - report.rows.length)
          )
            throw Error("bad_archived_page");
          report.rows.push(...p.rows.map((r) => r.values));
          reports.set(key, report);
        }
      }
      if ([...reports.values()].some((r) => r.total !== r.rows.length))
        throw Error("missing_archived_page");
      const { baseUrl, username, password, materialReport } = replayConfig;
      const child = spawnSync(
        process.platform === "win32" ? "python" : "python3",
        ["-B", "-m", "tests.material_trial_replay"],
        {
          cwd: resolve("tools/ainuoke-bridge"),
          encoding: "utf8",
          timeout: 20000,
          maxBuffer: 32 * 1024 * 1024,
          windowsHide: true,
          input: JSON.stringify({
            config: {
              baseUrl,
              username,
              password,
              ...request,
              ...(request.mode === "catalog-contracts"
                ? { materialReport }
                : {}),
            },
            directory: archives.map((a) => a.entry),
            reports: [...reports.values()],
          }),
          env: {
            PATH: process.env.PATH,
            NODE_ENV: "test",
            PYTHONUTF8: "1",
            PYTHONDONTWRITEBYTECODE: "1",
          },
        },
      );
      if (child.status !== 0) throw Error("offline_trial_failed");
      return JSON.parse(child.stdout);
    },
  };
}
