import assert from "node:assert/strict";
import { test } from "node:test";
import { startCatalogFixture } from "./ainuoke-catalog-fixture.ts";
import { withDeskBrowser } from "./next-desk-browser.mjs";
import {
  reliableWorkerFixture,
  selectedConfig,
} from "./selected-source-fixture.ts";
import { validateCatalogDiagnostic } from "../ainuoke-source/sync-diagnostics.ts";
import { publishNextCatalog } from "../ainuoke-source/catalog.ts";
import { accountFingerprint } from "../ainuoke-source/collector.ts";
import { randomUUID } from "node:crypto";
test("accepted factory style in Next", async (t) => {
  const f = await startCatalogFixture();
  t.after(f.close);
  const { capture } = await validateCatalogDiagnostic(
    reliableWorkerFixture(
      "catalog-discovery",
      "if report==6086103: mutate_rows(payload,lambda rows:rows[0].update(InsideOrderNo='SYN-REVISED'))",
      [],
      3,
    ),
    selectedConfig,
    { mode: "catalog-discovery", contracts: [] },
    Date.now(),
  );
  await publishNextCatalog(
    f.pool,
    f.sourceKey,
    accountFingerprint(selectedConfig),
    randomUUID(),
    capture.bundle,
  );
  const env = process.env;
  process.env = {
    ...env,
    WEAVEOPS_NEXT_DIRECT: "1",
    WEAVEOPS_NEXT_MATERIAL_SYNC: "1",
  };
  t.after(() => {
    process.env = env;
  });
  await withDeskBrowser(
    t,
    { ...f, origin: f.base },
    async ({ command, login, visit, has, evaluate, screen, errors }) => {
      await command("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 950,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await login(f.admin);
      await visit("/order-center");
      await has("SYN-STYLE-1");
      await evaluate(
        "(()=>{const s=document.querySelector('.oc-server-order-toolbar input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(s,'SYN-REVISED');s.dispatchEvent(new Event('input',{bubbles:true}))})()",
      );
      await evaluate(
        "document.querySelector('.oc-server-order-toolbar button[type=submit]').click()",
      );
      await has("1–1 / 1");
      await has("SYN-REVISED");
      await has("SYN-SALES-1");
      assert.equal(
        await evaluate('document.body.innerText.includes("SYN-IN-1")'),
        false,
      );
      await screen("current-factory-style");
      assert.deepEqual(errors, []);
    },
  );
});
