// Bounded synthetic transfer only. Mount one temporary key and two public
// certificates. No feed, installation, account, grant or application mounts.
import { randomBytes, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import {
  connection,
  endpoint,
  tailAddress,
} from "../../dist/server/server/edge/network.js";
import { digest } from "../../dist/server/server/ainuoke-source/edge-policy.js";
import { ensure } from "../../dist/server/server/edge/files.js";
const root = "/drill/";
const read = (name) => readFileSync(root + name);
const pin = (name) => digest(new X509Certificate(read(name)).raw);
const credentials = {
  key: read("tls.key"),
  cert: read("tls.crt"),
  ca: read("ca.crt"),
};
const peer = tailAddress(read("peer").toString().trim());
const local = tailAddress(read("local").toString().trim());
const mode = process.argv[2],
  count = 20,
  size = 512 * 1024;
const expires = Number(new X509Certificate(credentials.cert).validToDate);
ensure(
  peer !== local && expires > Date.now() && expires - Date.now() <= 86400000,
);
const timeout = setTimeout(() => process.exit(2), 300000);
async function run() {
  if (mode === "--listen") {
    let n = 0;
    const server = endpoint(
      credentials,
      peer,
      { public: pin("other.crt") },
      async (role, path, msg) => {
        ensure(
          role === "public" &&
            path === "/chunk" &&
            msg.n === n &&
            n < count &&
            typeof msg.block === "string",
        );
        const data = Buffer.from(msg.block, "base64");
        ensure(data.length === size);
        if (++n === count)
          setTimeout(() => {
            server.close();
            server.closeAllConnections();
          }, 1000);
        return { n, sha: digest(data) };
      },
    );
    server.listen(18443, local);
    await once(server, "listening");
    console.log("drill_ready");
    await once(server, "close");
    ensure(n === count);
  } else {
    ensure(mode === "--send");
    const start = Date.now(),
      client = connection(credentials, peer, 18443, pin("other.crt"));
    try {
      for (let n = 0; n < count; n++) {
        const data = randomBytes(size);
        const result = await client.post("/chunk", {
          n,
          block: data.toString("base64"),
        });
        ensure(result.n === n + 1 && result.sha === digest(data));
      }
      console.log(
        JSON.stringify({
          blocks: count,
          bytes: count * size,
          elapsedMs: Date.now() - start,
        }),
      );
    } finally {
      client.close();
    }
  }
}
run().then(
  () => clearTimeout(timeout),
  () => {
    console.error("drill_failed");
    process.exit(1);
  },
);
