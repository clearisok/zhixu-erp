import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { open, readFile, rename, unlink, readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  actorPattern,
  type Command,
  type AccountFailure,
  type AccountView,
  type AccountResponse,
} from "./contract.js";

type Profile = {
  username: string;
  password: string;
  state: "paused" | "blocked" | "enabled";
  lastLoginAt: string;
  problem: AccountFailure | null;
};
type RecordV1 = {
  version: string;
  profile: Profile | null;
  attempts: number[];
};
export type Owner = {
  status(actor: string): Promise<"connected" | "idle">;
  drop(actor: string): Promise<void>;
  login(
    actor: string,
    username: string,
    password: string,
  ): Promise<"connected" | "busy" | AccountFailure>;
};
const noRecord = (): RecordV1 => ({
  version: "empty",
  profile: null,
  attempts: [],
});
function missing(error: unknown) {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

// The dedicated account process is the sole writer. Never mount this directory in the website.
export class Vault {
  constructor(
    private readonly dir: string,
    private readonly key: Buffer,
  ) {
    if (key.length !== 32) throw Error("invalid_account_key");
  }
  async checkKey() {
    // Never treat a missing or swapped key as a fresh installation.
    const sentinel = join(this.dir, "key-check");
    const expected = createHmac("sha256", this.key)
      .update("next-personal-v1/site")
      .digest("hex");
    try {
      if ((await readFile(sentinel, "utf8")) !== expected)
        throw Error("key_changed");
    } catch (e) {
      if (
        !missing(e) ||
        (await readdir(this.dir)).some((file) => file !== "owner.lock")
      )
        throw e;
      const f = await open(sentinel, "wx", 0o600);
      try {
        await f.writeFile(expected);
        await f.sync();
      } finally {
        await f.close();
      }
    }
  }
  private binding(actor: string) {
    if (!actorPattern.test(actor)) throw Error("invalid_actor");
    return "weaveops-next/personal/ainuoke-d109/v1/" + actor;
  }
  private filename(actor: string) {
    return join(
      this.dir,
      createHmac("sha256", this.key)
        .update("name/" + this.binding(actor))
        .digest("hex") + ".enc",
    );
  }
  revision(actor: string, version: string) {
    return createHmac("sha256", this.key)
      .update("revision/" + this.binding(actor) + "/" + version)
      .digest("hex");
  }
  async load(actor: string): Promise<RecordV1> {
    let bytes: Buffer;
    try {
      bytes = await readFile(this.filename(actor));
    } catch (e) {
      if (missing(e)) return noRecord();
      throw e;
    }
    const decipher = createDecipheriv(
      "aes-256-gcm",
      this.key,
      bytes.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(this.binding(actor)));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([
        decipher.update(bytes.subarray(28)),
        decipher.final(),
      ]).toString("utf8"),
    );
  }
  async save(actor: string, value: RecordV1) {
    const file = this.filename(actor);
    const temp = file + "." + randomUUID();
    const nonce = randomBytes(12);
    const enc = createCipheriv("aes-256-gcm", this.key, nonce);
    enc.setAAD(Buffer.from(this.binding(actor)));
    const encrypted = Buffer.concat([
      enc.update(JSON.stringify(value), "utf8"),
      enc.final(),
    ]);
    const handle = await open(temp, "wx", 0o600);
    try {
      try {
        await handle.writeFile(
          Buffer.concat([nonce, enc.getAuthTag(), encrypted]),
        );
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temp, file);
      const directory = await open(this.dir, "r");
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
    } catch (e) {
      await unlink(temp).catch(() => {});
      throw e;
    }
  }
}

export class Accounts {
  // Only automatic login and same-revision connect requests can coalesce.
  // A save, pause, resume or removal never shares a result.
  private busy = new Map<string, {
    result: Promise<AccountResponse>;
    revision?: string;
  } | null>();
  private globalAttempts: number[] = [];
  private trying = false;
  constructor(
    private vault: Vault,
    private owner: Owner,
    private clock = Date.now,
  ) {}
  private async view(actor: string, rec: RecordV1, verified = false): Promise<AccountView> {
    const p = rec.profile;
    const letters = Array.from(p?.username ?? "");
    return {
      revision: this.vault.revision(actor, rec.version),
      state: p?.state ?? "empty",
      account: p
        ? letters.length <= 2
          ? "••••"
          : letters[0] + "••••" + letters.at(-1)
        : null,
      lastLoginAt: p?.lastLoginAt ?? null,
      connected:
        p?.state === "enabled" &&
        (verified || (await this.owner.status(actor)) === "connected"),
      problem: p?.problem ?? null,
    };
  }
  async run(actor: string, cmd: Command): Promise<AccountResponse> {
    const current = this.busy.get(actor);
    if (current !== undefined) {
      if (current && (cmd.action === "view" || cmd.action === "auto" ||
          (cmd.action === "connect" && cmd.revision === current.revision)))
        return current.result;
      return { error: "busy" };
    }
    const result = this.execute(actor, cmd);
    this.busy.set(actor, cmd.action === "auto" ? { result } :
      cmd.action === "connect" ? { result, revision: cmd.revision } : null);
    try {
      return await result;
    } finally {
      this.busy.delete(actor);
    }
  }
  private async execute(actor: string, cmd: Command): Promise<AccountResponse> {
    try {
      const rec = await this.vault.load(actor);
      const p = rec.profile;
      if (cmd.action === "view") return await this.view(actor, rec);
      if (
        "revision" in cmd &&
        cmd.revision !== this.vault.revision(actor, rec.version)
      )
        return { error: "conflict" };
      if (cmd.action === "auto" && p?.state !== "enabled")
        return await this.view(actor, rec);
      if (cmd.action !== "save" && !p) return { error: "conflict" };
      if (cmd.action === "pause" || cmd.action === "forget") {
        rec.profile =
          cmd.action === "forget"
            ? null
            : { ...p!, state: "paused", problem: null };
        rec.version = randomUUID();
        await this.vault.save(actor, rec);
        await this.owner.drop(actor);
        return await this.view(actor, rec);
      }
      if (cmd.action === "resume" && p?.state === "enabled")
        return { error: "conflict" };
      if (cmd.action === "connect" || cmd.action === "auto") {
        if (p?.state !== "enabled") return { error: "conflict" };
        if ((await this.owner.status(actor)) === "connected")
          return await this.view(actor, rec, true);
      }
      const now = this.clock();
      rec.attempts = rec.attempts.filter((t) => now - t < 600000);
      this.globalAttempts = this.globalAttempts.filter((t) => now - t < 60000);
      if (this.trying) return { error: "busy" };
      if (
        rec.attempts.length >= 5 ||
        rec.attempts.some((t) => now - t < 8000) ||
        this.globalAttempts.length >= 10
      )
        return { error: "limit" };
      this.trying = true;
      try {
        this.globalAttempts.push(now);
        rec.attempts.push(now);
        // Commit the attempt before network I/O. A crash must not enter an automatic login loop.
        rec.profile = p
          ? { ...p, state: "blocked", problem: "interrupted" }
          : null;
        rec.version = randomUUID();
        await this.vault.save(actor, rec);
        const { username, password } = cmd.action === "save" ? cmd : p!;
        const outcome = await this.owner
          .login(actor, username, password)
          .catch(() => "unavailable" as const);
        if (outcome === "busy") {
          // No login left the receiver. Keep the charge and the old profile,
          // including a pause. An unknown network result never takes this path.
          rec.profile = p;
          await this.vault.save(actor, rec);
          return { error: "busy" };
        }
        if (outcome === "connected") {
          rec.profile = {
            username,
            password,
            state: "enabled",
            problem: null,
            lastLoginAt: new Date(this.clock()).toISOString(),
          };
        } else {
          rec.profile = p ? { ...p, state: "blocked", problem: outcome } : null;
        }
        rec.version = randomUUID();
        try {
          await this.vault.save(actor, rec);
        } catch (e) {
          await this.owner.drop(actor);
          throw e;
        }
        const view = await this.view(actor, rec);
        return outcome === "connected" ? view : { ...view, problem: outcome };
      } finally {
        this.trying = false;
      }
    } catch {
      return { error: "unavailable" };
    }
  }
}
