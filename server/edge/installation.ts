import { createPublicKey } from "node:crypto";
import { readFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import { hash, sourceUuidValid } from "../ainuoke-source/contract.js";
import {
  hex,
  requireCurrent,
  verifyGrant,
  type OriginGrant,
} from "../ainuoke-source/edge-policy.js";
import {
  checkMaterialTrial,
  type MaterialTrial,
} from "../ainuoke-source/material-trial.js";
import { assertJuntoBuild, juntoHost } from "../local-edition/junto.js";
import { materialFeed, privateInput } from "../local-edition/material-feed.js";
import { read, ensure } from "./files.js";
import { tailAddress, type Role } from "./network.js";

export type Site = "receiver" | Role;
export type Settings = {
  site: Site;
  local: string;
  peer: string;
  pin: string;
  epoch: number;
  phase: OriginGrant["phase"];
  publicUser: string;
  serverPin: string;
  clientPins: Partial<Record<Role, string>>;
  owners: Partial<Record<Role, string>>;
  logical: string;
  sourceKey: string;
  binding: string;
};
export const privateRoot = "/private",
  state = "/edge-state",
  feedPath = "/material-feed",
  scratch = "/run/edge";
export const secret = (name: string) =>
  read(join(privateRoot, name), 32 * 1024);
export const field = async (name: string) =>
  (await secret(name)).toString().trim();
export const isPresent = async (path: string) => {
  try {
    await lstat(path);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
};
export async function installation(site: Site) {
  ensure(
    process.platform === "linux" &&
      process.getgid?.() === 65534 &&
      process.getuid?.() === (site === "personal" ? 10002 : 10001),
    "edge_process",
  );
  const revision = process.env.WEAVEOPS_REVISION ?? "";
  assertJuntoBuild(
    JSON.parse(await readFile("dist/client/build-info.json", "utf8")),
    revision,
  );
  const cfg: Settings = JSON.parse(await field("edge.json"));
  ensure(
    cfg.site === site &&
      Object.keys(cfg.clientPins).every((k) =>
        ["public", "personal"].includes(k),
      ) &&
      tailAddress(cfg.local) !== tailAddress(cfg.peer) &&
      hex(cfg.publicUser) &&
      hex(cfg.serverPin) &&
      hex(cfg.clientPins.public) &&
      sourceUuidValid(cfg.owners.public) &&
      (!cfg.clientPins.personal ||
        (hex(cfg.clientPins.personal) &&
          sourceUuidValid(cfg.owners.personal) &&
          cfg.owners.personal !== cfg.owners.public &&
          cfg.clientPins.public !== cfg.clientPins.personal)),
  );
  const grant = verifyGrant(
    JSON.parse(await field("grant.json")),
    createPublicKey(await secret("authority.pub")),
    cfg,
  );
  const tls = {
    key: await secret("tls.key"),
    cert: await secret("tls.crt"),
    ca: await secret("ca.crt"),
  };
  async function enabled() {
    requireCurrent(grant);
    ensure(
      !(await isPresent("/private/revoked")) &&
        (await field("enabled")) === hash(grant),
      "edge_revoked",
    );
  }
  return { cfg, grant, tls, enabled, revision };
}
export async function siteFeed(grant: OriginGrant) {
  const target = JSON.parse(await privateInput("/private/install.json"));
  ensure(
    target.target === juntoHost &&
      typeof target.id === "string" &&
      target.id.length > 0,
  );
  const scope: MaterialTrial = checkMaterialTrial(
    JSON.parse(await privateInput("/private/pins.json")),
    grant.sourceKey,
    grant.logical,
  );
  const feed = materialFeed(feedPath, target.id, scope);
  ensure(feed.binding === grant.binding, "edge_install");
  return { install: target.id as string, scope, feed };
}
