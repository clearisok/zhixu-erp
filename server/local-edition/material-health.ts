import { materialFeed, privateInput } from "./material-feed.js";
import { nextHealthy } from "./next-schedule.js";
import { DEFAULT_SYNC_POLICY } from "../ainuoke-source/sync-schedule.js";
const interval = DEFAULT_SYNC_POLICY.catalogMinutes * 60000;
const out = "/material-feed";
async function health() {
  const target = JSON.parse(await privateInput("/private/install.json"));
  const pins = JSON.parse(await privateInput("/private/pins.json"));
  const feed = materialFeed(out, target.id, pins);
  const index = await feed.index();
  const now = Date.now(),
    age = now - Date.parse(index.checkedAt);
  if (index.paused || !(age >= 0 && age < 2 * interval)) return false;
  if (process.env.WEAVEOPS_NEXT_DIRECT !== "1") return true;
  // Never run the collector, write a pause or read credentials from a probe.
  const plan = await feed.loadSchedule();
  if (!plan || !nextHealthy(plan, now)) return false;
  await Promise.all([feed.directory.manifest(), feed.freight.manifest()]);
  return (
    !index.contracts.length || index.contracts.some((c) => !!c.at && !c.pending)
  );
}

health().then(
  (ok) => {
    process.exitCode = ok ? 0 : 1;
  },
  () => {
    process.exitCode = 1;
  },
);
