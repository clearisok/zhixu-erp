import {createPersistedMaterialHistoryReader} from './ainuoke-source/history.js';
import { sourceReadConfig } from "./ainuoke-source/reader.js";
import { createConfiguredMaterialPorts } from './ainuoke-source/configured-material-reader.js';
import { createPaymentSnapshotReader, paymentReadConfig } from './ainuoke-source/payment-request-store.js';
import { createGarmentShipmentReader, garmentShipmentReadConfig } from './ainuoke-source/garment-shipment-store.js';
import { createServer } from "node:http";
import { createApp } from "./app.js";
import { publishedCostDirectory } from "./cost/search.js";
import { S3AttachmentStorage } from "./attachments/s3-storage.js";
import { assertRuntimeBuildIdentity } from "./build-identity.js";
import { bootstrapAdmin } from "./auth/bootstrap.js";
import { createIdentityAuthority } from "./auth/identity-authority.js";
import { synchronizePermissionCatalog } from "./auth/permissions.js";
import { loadServerConfig, type ServerConfig } from "./config.js";
import { StorageConfigLoadError } from "./attachments/storage-config-loader.js";
import { closeDatabasePool, createDatabasePool } from "./db/pool.js";
import { PendingMigrationsError, verifyMigrationsCurrent } from "./db/migration-runner.js";
import { initializeServer } from "./startup.js";

if (process.env.NODE_ENV === "production") await assertRuntimeBuildIdentity(process.env.ZHIXU_STATIC_DIR?.trim() || "dist/client");
let config: ServerConfig;
try { config = loadServerConfig(); }
catch (error) {
  process.stderr.write(`${JSON.stringify({ event: "server_config_failed",
    code: error instanceof StorageConfigLoadError ? error.code : "SERVER_CONFIG_INVALID",
    field: error instanceof StorageConfigLoadError ? error.field : "serverConfig" })}\n`);
  process.exit(1); // before S3 construction, pool, permissions/bootstrap and listen
}
const attachmentStorage = config.attachmentStorage.kind === "s3" ? new S3AttachmentStorage(config.attachmentStorage) : undefined;
const materialSourceConfig = sourceReadConfig(process.env, config.identityMode);
const paymentSourceConfig = paymentReadConfig(process.env, config.identityMode);
const garmentSourceConfig = garmentShipmentReadConfig(process.env, config.identityMode);
const pool = createDatabasePool({
  connectionString: config.databaseUrl,
  max: config.databasePoolMax,
});
const identityAuthority = createIdentityAuthority(pool, config.identityMode);

let server: ReturnType<typeof createServer> | null = null;
let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  process.stdout.write(`${JSON.stringify({ event: "server_shutdown", signal })}\n`);
  if (!server) {
    await closeDatabasePool(pool);
    process.exit(0);
  }
  server.close(async () => {
    await closeDatabasePool(pool);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

try {
  await initializeServer({
    verifyMigrations: () => verifyMigrationsCurrent(pool, config.migrationsDirectory),
    synchronizePermissions: () => config.identityMode === "session" ? synchronizePermissionCatalog(pool) : Promise.resolve(),
    bootstrapAdmin: () => config.identityMode === "session" ? bootstrapAdmin(pool, config.bootstrapAdmin) : identityAuthority.verify(),
    listen: async () => {
      const orderMaterialRead = materialSourceConfig ? await createConfiguredMaterialPorts(pool, materialSourceConfig, process.env,
        () => process.stderr.write(`${JSON.stringify({event:'material_confirmation_unavailable'})}\n`)) : undefined;
      server = createServer(createApp({
        pool,
        costing: config.host === "127.0.0.1" && config.identityMode === "session" && process.env.WEAVEOPS_COST_HOME
          ? (await import("./cost/routes.js")).createCosting(
              process.env.WEAVEOPS_COST_HOME, undefined, false,
              materialSourceConfig ? publishedCostDirectory(pool, materialSourceConfig.sourceKey) : undefined,
            ) : undefined,
        allowedOrigins: config.allowedOrigins,
        security: {
          secureCookies: config.secureCookies,
          sessionTtlSeconds: config.sessionTtlSeconds,
        },
        staticDirectory: config.staticDirectory,
        identityAuthority,
        orderCommandMode: config.orderCommandMode,
        attachmentStorage,
        orderMaterialRead,
        materialArrivalSource: materialSourceConfig,
        orderPaymentRead: paymentSourceConfig ? createPaymentSnapshotReader(pool, paymentSourceConfig) : undefined,
        orderGarmentShipmentRead: garmentSourceConfig ? createGarmentShipmentReader(pool, garmentSourceConfig) : undefined,
        orderMaterialHistory: materialSourceConfig ? createPersistedMaterialHistoryReader(pool, materialSourceConfig) : undefined,
      }));
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => reject(error);
        server?.once("error", onError);
        server?.listen(config.port, config.host, () => {
          server?.off("error", onError);
          process.stdout.write(`${JSON.stringify({
            event: "server_listening",
            environment: config.environment,
            identityMode: config.identityMode,
            orderCommandMode: config.orderCommandMode,
            host: config.host,
            port: config.port,
          })}\n`);
          resolve();
        });
      });
    },
  });
} catch (error) {
  process.stderr.write(`${JSON.stringify({
    event: "server_startup_failed",
    errorClass: error instanceof Error ? error.name : "UnknownError",
    code: error instanceof PendingMigrationsError ? error.code : "startup_preflight_failed",
    message: error instanceof PendingMigrationsError
      ? error.message
      : "Server startup preflight failed. Review server logs and database migration state.",
  })}\n`);
  await closeDatabasePool(pool);
  process.exitCode = 1;
}

if (server) {
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}
