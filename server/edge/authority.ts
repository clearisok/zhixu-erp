import { join } from "node:path";
import { unlink } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { hash } from "../ainuoke-source/contract.js";
import { atomic, ensure } from "./files.js";
import { installation, scratch } from "./installation.js";
import { connection, retry, Temporary, type Role } from "./network.js";
import { sequence } from "./journal.js";

export async function authority(
  role: Role,
  abort: AbortController,
  stop: () => void,
  interrupt?: () => void,
) {
  const site = await installation(role);
  const { cfg, grant, tls, enabled } = site;
  ensure(role === "public" || grant.phase === "live");
  const pin = hash(grant),
    id = cfg.owners[role],
    epoch = grant.epoch;
  ensure(id && cfg.clientPins[role]);
  const { post, close } = connection(tls, cfg.peer, 18443, cfg.serverPin);
  const path = join(scratch, "lease.json");
  const lock = sequence();
  let interruptions = 0;
  let until = 0,
    issued = 0,
    connected = false,
    activity: string = grant.phase === "verify" ? "verify" : role;
  const invalidate = async () => {
    connected = false;
    await unlink(path).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
  };
  const write = async () => {
    await enabled();
    ensure(Date.now() < until - 2000 && Date.now() - issued < 30000);
    await atomic(
      path,
      Buffer.from(
        JSON.stringify({
          issued,
          until,
          grant: pin,
          publicUser: cfg.publicUser,
          role: activity,
        }),
      ),
    );
  };
  async function beat() {
    return lock(async () => {
      abort.signal.throwIfAborted();
      await enabled();
      const now = Date.now();
      let reply;
      try {
        reply = (await post("/lease", { id, pin, epoch, now }, 6000)) as {
          id: string;
          pin: string;
          epoch: number;
          issued: number;
          until: number;
        };
      } catch (e) {
        if (e instanceof Temporary) {
          interruptions++;
          interrupt?.();
        }
        await invalidate();
        throw e;
      }
      ensure(
        reply.id === id &&
          reply.pin === pin &&
          reply.epoch === epoch &&
          Math.abs(reply.issued - Date.now()) < 10000 &&
          reply.until - reply.issued <= 90000 &&
          reply.until <= grant.expires,
      );
      issued = Date.now();
      until = Math.min(reply.until, issued + 90000);
      await write();
      connected = true;
    });
  }
  const check = async () => {
    abort.signal.throwIfAborted();
    await enabled();
    if (
      !connected ||
      Date.now() - issued >= 30000 ||
      Date.now() >= until - 2000
    )
      throw new Temporary("edge_disconnected");
  };
  const refresh = async () => {
    while (!abort.signal.aborted) {
      await sleep(15000, undefined, { signal: abort.signal });
      await retry(beat, abort.signal, (n) =>
        console.warn(JSON.stringify({ event: "edge_lease_wait", attempt: n })),
      );
    }
  };
  await invalidate();
  await retry(beat, abort.signal, (n) =>
    console.warn(JSON.stringify({ event: "edge_lease_wait", attempt: n })),
  );
  const watchdog = setInterval(() => {
    if (until && Date.now() >= until - 3000) {
      stop();
      until = 0;
    }
  }, 1000);
  abort.signal.addEventListener(
    "abort",
    () => {
      clearInterval(watchdog);
      close();
      stop();
      void invalidate().catch(() => {});
    },
    { once: true },
  );
  void refresh().catch(() => {
    if (!abort.signal.aborted) {
      process.exitCode = 1;
      abort.abort();
    }
  });
  async function costMode(on: boolean) {
    ensure(role === "public" && grant.phase === "live");
    await lock(async () => {
      activity = on ? "cost" : "public";
      await check();
      await write();
    });
  }
  return { ...site, post, check, costMode, interruptions: () => interruptions };
}
