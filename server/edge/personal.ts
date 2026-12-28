import { diagnostics } from "./diagnostics.js";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { resolve } from "node:path";
import { hash } from "../ainuoke-source/contract.js";
import { authority } from "./authority.js";
import { ensure, directory, MiB } from "./files.js";
import { scratch, state } from "./installation.js";
import { audit, code, pulse, register } from "./status.js";
import { receive, type Job } from "./relay.js";
import { retry } from "./network.js";

const abort = new AbortController();
let child: ChildProcessWithoutNullStreams | undefined;
let pending: { ok: (reply: unknown) => void; fail: () => void } | undefined;
let chunks: Buffer[] = [];
let bytes = 0;
function stop() {
  const current = child;
  child = undefined;
  current?.kill("SIGKILL");
  pending?.fail();
  pending = undefined;
  chunks = [];
  bytes = 0;
}
process.once("SIGINT", () => abort.abort());
process.once("SIGTERM", () => abort.abort());
async function main() {
  process.umask(0o077);
  await diagnostics(state, abort.signal);
  await directory(scratch);
  const site = await authority("personal", abort, stop);
  await register(state, site.grant, site.cfg);
  async function request(input: Job | { keep: string[] }, timeout: number) {
    await site.check();
    ensure(!pending && timeout > 0);
    if (!child) {
      const worker = (child = spawn(
        "python3",
        ["-B", "-m", "ainuoke_bridge.edge_personal"],
        {
          cwd: resolve("tools/ainuoke-bridge"),
          stdio: "pipe",
          env: {
            NODE_ENV: "production",
            PATH: process.env.PATH,
            PYTHONUTF8: "1",
            WEAVEOPS_EDGE_ROLE: "personal",
            WEAVEOPS_EDGE_GRANT: hash(site.grant),
          },
        },
      ));
      const lost = () => {
        if (child === worker) stop();
      };
      worker.on("error", lost).on("exit", lost);
      worker.stdin.on("error", lost);
      worker.stderr.resume();
      worker.stdout.on("error", lost).on("data", (chunk: Buffer) => {
        if (child !== worker) return;
        bytes += chunk.length;
        if (!pending || bytes > 7 * MiB) return stop();
        const newline = chunk.indexOf(10);
        chunks.push(chunk);
        if (newline < 0) return;
        try {
          ensure(newline === chunk.length - 1);
          const response = JSON.parse(Buffer.concat(chunks).toString());
          chunks = [];
          bytes = 0;
          pending.ok(response);
          pending = undefined;
        } catch {
          stop();
        }
      });
    }
    const active = child;
    return new Promise<unknown>((ok, fail) => {
      const timer = setTimeout(stop, timeout);
      pending = {
        ok: (value) => {
          clearTimeout(timer);
          ok(value);
        },
        fail: () => {
          clearTimeout(timer);
          fail(Error("edge_reader_stopped"));
        },
      };
      active.stdin.write(JSON.stringify(input) + "\n");
    });
  }
  while (!abort.signal.aborted) {
    await retry(
      async () => {
        await site.check();
        await audit(state);
        await pulse(scratch, site.revision, "ok");
        await receive(
          site.post,
          "personal",
          10000,
          site.check,
          (job) => request(job, job.until - Date.now() - 250),
          async (keep) => {
            if (child) await request({ keep }, 1500);
          },
        );
      },
      abort.signal,
      (n) => {
        stop();
        console.warn(
          JSON.stringify({ event: "edge_personal_wait", attempt: n }),
        );
      },
    );
  }
}
main()
  .catch((e) => {
    if (!abort.signal.aborted) {
      console.error(code(e));
      process.exitCode = 1;
    }
  })
  .finally(() => {
    abort.abort();
    stop();
  });
