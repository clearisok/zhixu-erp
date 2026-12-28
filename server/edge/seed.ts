import { join } from "node:path";
import {
  installation,
  siteFeed,
  secret,
  state,
  feedPath,
} from "./installation.js";
import { ensure, limit, atomic } from "./files.js";
import { packageSeed, snapshot } from "./handover.js";
import { code } from "./status.js";

// Use only under the same exclusive lock as the production writer. Stdout is
// an opaque handover blob piped between the two enrolled hosts over SSH.
async function main() {
  process.umask(0o077);
  const exporting = process.argv[2] === "--export";
  ensure(exporting || process.argv[2] === "--import");
  const { grant } = await installation(exporting ? "receiver" : "public");
  ensure(grant.phase === "verify");
  if (exporting) {
    const { feed } = await siteFeed(grant);
    const data = packageSeed(
      await secret("seed.key"),
      feed.binding,
      await snapshot(feedPath, feed),
    );
    ensure(!process.stdout.isTTY && data.length <= limit);
    process.stdout.write(data);
  } else {
    const chunks: Buffer[] = [];
    let n = 0;
    for await (const chunk of process.stdin) {
      n += chunk.length;
      ensure(n <= limit);
      chunks.push(chunk);
    }
    ensure(n > 28);
    await atomic(join(state, "seed.bin"), Buffer.concat(chunks), 0o600, true);
  }
}
main().catch((e) => {
  console.error(code(e));
  process.exitCode = 1;
});
