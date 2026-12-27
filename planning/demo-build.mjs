// Only registered by the private Vite build. Production aliases, API clients,
// session providers and the Browser storage bootstrap are never initialized.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const runtime = resolve(here, "demo-runtime.ts");
const adapters = new Set(
  [
    "components/foundation/server-navigation-protection",
    "components/foundation/server-navigation-modules",
    "components/foundation/sidebar-preference",
    "features/server-auth",
    "features/server-auth/identity-mode",
    "features/permissions",
    "features/permissions/components/permission-provider",
    "features/runtime/build-info",
    "features/global-search",
    "features/quote-center/authority/quote-authority",
    "features/quote-center/components/server-list-thumbnail",
    "features/quote-center/components/quote-direct-create",
    "features/quote-center/server/list-image-loader",
    "features/production-scheduling/server/production-plan-client",
    "features/production-scheduling/server/production-plan-outbox",
    "features/next-desk/data",
    "features/next-desk/use-ledger-access",
    "features/next-desk/commercial",
    "features/next-desk/material-reconciliation",
    "features/operations-settings/components/server-production-reference-picker",
  ].map((p) => resolve(root, p)),
);

export function demoBuild() {
  return {
    name: "planning-only",
    enforce: "pre",
    transform(code, id) {
      // V4 compares ISO dates to total arrivals. Keep its calculation cutoff
      // but do not print that cutoff as evidence of an undated receipt.
      if (id === resolve(root, "features/next-desk/material-events.tsx")) {
        const display = 't.src === "undated" ? "历史无日期" : t.arr';
        if (!code.includes("        t.arr,") || !code.includes('t.arr || "—"'))
          this.error("请核对本地到厂日展示位置");
        return {
          code: code
            .replace("        t.arr,", "        " + display + ",")
            .replace('t.arr || "—"', display + ' || "—"'),
          map: null,
        };
      }
      if (id === resolve(root, "features/next-desk/boards.tsx")) {
        return {
          code:
            'import { readDemoCargo as fetch } from "planning:board";\n' + code,
          map: null,
        };
      }
    },
    resolveId(id, importer) {
      if (id === "planning:board") return resolve(here, "demo-board.ts");
      if (id === "next/navigation") return runtime;
      if (!importer) return;
      const file = id.startsWith("@/")
        ? resolve(root, id.slice(2))
        : resolve(dirname(importer), id);
      if (
        file === resolve(root, "components/foundation/server-user-menu") &&
        importer.endsWith("/foundation/app-shell.tsx")
      )
        return resolve(here, "demo-context.tsx");
      if (adapters.has(file)) return runtime;
      if (
        (file === resolve(root, "features/next-desk/timeline") &&
          importer.endsWith("/server-production-scheduling-page.tsx")) ||
        (file === resolve(root, "features/next-desk/material-events") &&
          importer.endsWith("/next-desk/material-desk.tsx"))
      )
        return resolve(here, "demo-context.tsx");
      if (
        file === resolve(root, "features/next-desk/model") &&
        /\/next-desk\/(timeline|desk|editor|boards)\.tsx$/.test(importer)
      )
        return resolve(here, "demo-clock.ts");
      if (file === resolve(root, "components/foundation"))
        return resolve(here, "demo-foundation.ts");
    },
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        for (const id of Object.keys(chunk.modules)) {
          if (
            /\/(server-auth-client|production-plan-client|production-plan-outbox|permission-provider|sidebar-preference)\.tsx?$/.test(
              id,
            )
          )
            this.error("正式客户端不能进入演示包 " + id);
        }
      }
    },
  };
}
