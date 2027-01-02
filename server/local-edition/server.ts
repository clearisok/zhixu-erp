import { withStatus } from "../edge/continuity.js";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { lstat, readFile, realpath } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import pg from "pg";
import { createApp } from "../app.js";
import { serveGrantChecks } from "../personal-ainuoke/grant-check.js";
import { nextToolbox } from "../toolbox.js";
import { publishedCostDirectory } from "../cost/search.js";
import { createIdentityAuthority } from "../auth/identity-authority.js";
import { verifyMigrationsCurrent } from "../db/migration-runner.js";
import { createPersistedMaterialHistoryReader } from "../ainuoke-source/history.js";
import { createPersistedMaterialPorts } from "../ainuoke-source/reader.js";
import { readPrivateMaterialConfirmations } from "../ainuoke-source/configured-material-reader.js";
import { parseLocalUnitConfirmations } from "../ainuoke-source/local-unit-confirmations.js";
import { createPaymentSnapshotReader } from "../ainuoke-source/payment-request-store.js";
import { createGarmentShipmentReader } from "../ainuoke-source/garment-shipment-store.js";
import { sendError, requestId } from "../http/responses.js";
import { loadGpsSnapshot } from "../cargo/gps-source.js";
import { verifyGpsPhases } from "../cargo/gps-view.js";
import {
  assertJuntoBuild,
  juntoHost,
  juntoOrigin,
  juntoRequest,
} from "./junto.js";
import { guardRecovery, readerGeneration, signedInUsers, watchRecovery } from "../personal-ainuoke/recovery.js";
import { accountPort } from "../personal-ainuoke/route.js";
import {directService} from "./direct-service.js";
import { materialFeed } from "./material-feed.js";
import { loadMaterialScope, loadMaterialTrial } from "./material-trial.js";
import { localObjects } from "./storage.js";

async function privateDirectory(dir: string) {
  const info = await lstat(dir);
  if (
    (await realpath(dir)) !== dir ||
    !info.isDirectory() ||
    info.mode & 0o077 ||
    info.uid !== process.getuid?.()
  )
    throw Error("expected_private_directory");
}

async function start(folder: string, port: number, hosted: boolean) {
  if (!folder || !Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("invalid_local_target");
  const root = resolve(folder);
  const scope = basename(root);
  if (
    hosted
      ? root !== "/state/next" || port !== 3000
      : !/^(?:edition|trial[1-9]\d{0,2})$/u.test(scope)
  )
    throw Error("invalid_local_scope");
  for (const dir of hosted
    ? ["", "objects"]
    : ["", "data", "objects", "socket"])
    await privateDirectory(join(root, dir));
  const marker = JSON.parse(await readFile(join(root, "ready.json"), "utf8"));
  if (hosted) {
    if (marker.target !== juntoHost) throw Error("wrong_junto_target");
    assertJuntoBuild(
      JSON.parse(await readFile("dist/client/build-info.json", "utf8")),
      process.env.WEAVEOPS_REVISION ?? "",
    );
  } else if (marker.target !== undefined) throw Error("wrong_local_target");
  const host = hosted ? juntoHost : "127.0.0.1:" + port;
  const origin = hosted ? juntoOrigin : "http://" + host;
  const pool = new pg.Pool({
    host: hosted ? "/run/next-pg" : join(root, "socket"),
    port: 5432,
    user: "quote_trial",
    database: "weaveops",
    max: 12,
    connectionTimeoutMillis: 8000,
    application_name: "weaveops_local",
  });
  let checks: Awaited<ReturnType<typeof serveGrantChecks>> | undefined;
  try {
    const {
      rows: [instance],
    } = await pool.query(
      `SELECT current_database() db, current_user AS who, current_setting('listen_addresses') AS listen,
         inet_server_addr() IS NULL AS local_socket, install_id AS id, captured_at, source_digest
         FROM public.wo_edition_install WHERE singleton`,
    );
    if (
      !instance ||
      instance.db !== "weaveops" ||
      instance.who !== "quote_trial" ||
      instance.listen !== "" ||
      !instance.local_socket ||
      instance.id !== marker.id ||
      instance.captured_at.getTime() !== Date.parse(marker.when) ||
      instance.source_digest !== marker.manifest
    )
      throw Error("wrong_local_cluster");
    await verifyMigrationsCurrent(pool, resolve("database/migrations"));
    const { rows: profiles } = await pool.query(
      "SELECT source_key, account_fingerprint FROM ainuoke_source_profiles WHERE enabled",
    );
    if (profiles.length !== 1) throw Error("snapshot_profile_invalid");
    const sourceKey = profiles[0].source_key;
    const unitFile = join(root, "unit-confirmations.json");
    if (
      createHash("sha256")
        .update(await readFile(unitFile))
        .digest("hex") !== marker.units
    )
      throw Error("unit_evidence_mismatch");
    const receipts = parseLocalUnitConfirmations(
      await readPrivateMaterialConfirmations(unitFile),
      sourceKey,
      profiles[0].account_fingerprint,
    );
    const material = { sourceKey, maxAgeMs: 600_000 };
    const security = {
      secureCookies: hosted,
      sessionTtlSeconds: 43_200,
      cookieScope: (hosted ? "junto-next" : scope) as
        | "junto-next"
        | "edition"
        | `trial${number}`,
    };
    const identityAuthority = createIdentityAuthority(
      pool,
      "session",
      security,
    );
    const storage = localObjects(join(root, "objects"), instance.id);
    const attachments = await pool.query(
      "SELECT storage_key, byte_size, sha256 FROM quote_attachments WHERE lifecycle='available'",
    );
    for (const a of attachments.rows) {
      const stat = await storage.head(a.storage_key);
      if (
        !stat ||
        stat.byteSize !== Number(a.byte_size) ||
        stat.sha256 !== a.sha256
      )
        throw Error("local_attachment_integrity");
    }
    const live = hosted && process.env.WEAVEOPS_NEXT_MATERIAL_SYNC === "1";
    const direct=live&&process.env.WEAVEOPS_NEXT_DIRECT==="1";
    const feed = live
      ? materialFeed(
          "/material-feed",
          instance.id,
          await loadMaterialScope(
            "/material-config",
            pool,
            sourceKey,
            profiles[0].account_fingerprint,
            direct,
          ),
        )
      : undefined;
    if (feed) await feed.index();
    const archive=verifyGpsPhases(await loadGpsSnapshot(root, marker.gps));
    const source=direct&&feed?await directService(pool,feed,sourceKey,profiles[0].account_fingerprint,archive):undefined;
    const costDirectory = publishedCostDirectory(pool, sourceKey, profiles[0].account_fingerprint);
    const toolbox = hosted ? nextToolbox(process.env) : undefined;
    const socket = "/personal-channel/accounts.sock";
    const edgeOnly = process.env.WEAVEOPS_EDGE_ONLY === "1";
    const portAccount = hosted && process.env.WEAVEOPS_PERSONAL_ACCOUNTS === "1"
      ? accountPort(socket, edgeOnly) : undefined;
    const recoveryBinding = edgeOnly && feed &&
      process.env.WEAVEOPS_EDGE_OBSERVE === "1" && process.env.WEAVEOPS_TOOLBOX_WRITES === "0"
      ? feed.binding : undefined;
    const personalAccount = portAccount && recoveryBinding
      ? guardRecovery(portAccount, () => readerGeneration(recoveryBinding, socket),
          async actor => (await signedInUsers(pool, actor)).includes(actor))
      : portAccount;
    const costing = hosted
        ? process.env.WEAVEOPS_NEXT_COSTING === "1"
          ? (await import("../cost/routes.js")).createCosting(
              "/cost-history",
              (await import("../../tools/cost/connector.js")).nextCostReader(),
              true,
              costDirectory,
              pool,
            )
          : undefined
        : process.env.WEAVEOPS_COST_HOME
          ? (await import("../cost/routes.js")).createCosting(process.env.WEAVEOPS_COST_HOME, undefined, false, costDirectory)
          : undefined;
    const app = createApp({
      pool,
      toolbox,
      costing,
      security,
      identityAuthority,
      localCargo: true,
      localEdition: {
        ...(source && process.env.WEAVEOPS_DISABLE_MATERIAL_CHANGES !== "1" ? {changes:source.changes}:{}),
        get gps(){ return source?.read()??archive; },
        weaveopsAt: marker.when,
        ...(personalAccount ? { personalAccount } : {}),
        ...(feed
          ? { materialSync: process.env.WEAVEOPS_EDGE_OBSERVE==="1"
              ? async()=>withStatus(await feed.index(),feed.binding) : feed.index }
          : hosted && process.env.WEAVEOPS_NEXT_MATERIAL_TRIAL === "1"
            ? {
                materialTrial: await loadMaterialTrial(
                  root,
                  pool,
                  sourceKey,
                  profiles[0].account_fingerprint,
                ),
              }
            : {}),
      },
      allowedOrigins: [origin],
      attachmentStorage: storage,
      staticDirectory: resolve("dist/client"),
      orderCommandMode: "enabled",
      orderMaterialRead: createPersistedMaterialPorts(
        pool,
        material,
        Date.now,
        receipts,
      ),
      materialArrivalSource: material,
      orderMaterialHistory: createPersistedMaterialHistoryReader(
        pool,
        material,
      ),
      orderPaymentRead: createPaymentSnapshotReader(pool, { sourceKey }),
      orderGarmentShipmentRead: createGarmentShipmentReader(pool, {
        sourceKey,
      }),
    });
    const server = createServer((req, res) => {
      if (hosted) {
        res.setHeader("X-Robots-Tag", "noindex, nofollow");
        res.setHeader("Strict-Transport-Security", "max-age=86400");
        res.setHeader("Cache-Control", "private, no-store");
        const action = juntoRequest(req.headers, req.method, req.url);
        if (action !== "allow") {
          if (action === "reject") res.writeHead(403);
          else res.writeHead(308, { Location: juntoOrigin + req.url });
          res.end();
          return;
        }
      } else if (
        req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== origin)
      ) {
        res.writeHead(403);
        res.end();
        return;
      }
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader(
        "Content-Security-Policy",
        "connect-src 'self'; frame-ancestors 'none'; object-src 'none'; img-src 'self' blob: data:;",
      );
      const path = URL.parse(req.url ?? "/", origin)?.pathname;
      if (!path) {
        res.writeHead(400);
        res.end();
        return;
      }
      if (path === "/__edition_ready" && req.method === "GET") {
        res.writeHead(200, {
          "Cache-Control": "no-store",
          "Content-Type": "text/plain",
        });
        res.end(hosted ? "ready" : "weaveops-local-" + instance.id);
        return;
      }
      if (
        req.method === "POST" &&
        (path === "/api/v1/ainuoke/catalog/sync" ||
          path === "/api/v1/ainuoke/catalog/sync-order")
      ) {
        sendError(
          res,
          409,
          "offline_snapshot",
          hosted
            ? live
              ? "本站物料按计划自动采集，不支持手动同步。"
              : "本站使用独立数据副本，不会向来源系统发起同步。"
            : "本机使用独立数据副本，不会向来源系统发起同步。",
          requestId(),
        );
        return;
      }
      app(req, res);
    });
    if (toolbox?.managedGrants) checks = await serveGrantChecks(pool, toolbox.managedGrants);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, hosted ? "0.0.0.0" : "127.0.0.1", resolve);
    });
    console.log(hosted ? "Junto Next ready" : "Local edition ready");
    const stopRecovery = portAccount && recoveryBinding
      ? watchRecovery(pool, recoveryBinding, socket, portAccount) : undefined;
    let closing = false;
    const shutdown = () => {
      if (closing) return;
      closing = true;
      stopRecovery?.();
      source?.stop();
      checks?.close();
      // A 202 ends the HTTP request before the original session is rechecked.
      const drained = costing?.drain();
      server.close(() => {
        void Promise.resolve(drained).then(() => pool.end());
      });
    };
    for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const)
      process.once(signal, shutdown);
  } catch (e) {
    checks?.close();
    await pool.end();
    throw e;
  }
}

process.umask(0o077);
const junto = process.argv.length === 3 && process.argv[2] === "--junto-next";
start(
  junto ? "/state/next" : process.argv[2],
  junto ? 3000 : Number(process.argv[3]),
  junto,
).catch((e) => {
  console.error(
    junto ? "Junto Next could not start" : "Local edition could not start",
    e?.code ??
      (e instanceof Error && /^[a-z_]+$/u.test(e.message)
        ? e.message
        : "startup_failed"),
  );
  process.exitCode = 1;
});
