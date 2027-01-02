// Replace the mTLS transport only. Both endpoint validators and the per-job
// mutation state machine run with the same personal session as the browser.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { receive, relay } from "../edge/relay.ts";
import assert from "node:assert/strict";

const grants = new Set();
for (const [setting, flag, permission] of [
  ["TOOL_EDGE_UPLOADS", "WEAVEOPS_EDGE_UPLOADS", "allow-uploads"],
  ["TOOL_EDGE_REVIEW_DRAFTS", "WEAVEOPS_EDGE_REVIEW_DRAFTS", "allow-review-drafts"],
]) {
  if (process.env[setting] === "1") {
    process.env[flag] = "1";
    grants.add(permission);
  }
}
const host = relay("personal", async () => {}, async (name) => assert(grants.has(name)));
const worker = spawn(process.argv[2], ["-B", "server/integration/toolbox-edge-fixture.py", "--worker"], {
  stdio: ["pipe", "pipe", "ignore"],
});
const lines = createInterface({ input: worker.stdout })[Symbol.asyncIterator]();
const ask = async (message) => {
  worker.stdin.write(JSON.stringify(message) + "\n");
  return JSON.parse((await lines.next()).value);
};
try {
  for await (const line of createInterface({ input: process.stdin })) {
    const {input,review,payment} = JSON.parse(line);
    const abort = new AbortController();
    const offer = host.offer(input,abort.signal);
    try {
      const polled = host.poll(0);
      const ready = await Promise.race([offer.then(value => ({ value })), polled.then(job => ({ job }))]);
      if ("value" in ready) {
        console.log(JSON.stringify(ready.value));
        continue;
      }
      const job = ready.job || await host.poll(500);
      if (job) {
        await receive(async (path, data) => {
          if (path === "/poll") return { job, keep: host.keep() };
          assert.equal(path, "/reply");
          return host.reply(data);
        }, "personal", 0, async () => {}, async (work) => {
          let reply = await ask({...work,review,payment});
          while (reply.permit) {
            const {allowed} = await host.permit({id:work.id,step:reply.permit});
            reply = await ask({allowed});
          }
          return reply;
        }, async keep => assert.deepEqual(await ask({keep}), {ok:true}));
      }
      console.log(JSON.stringify(await offer));
    } catch {
      abort.abort();
      await offer.catch(() => {});
      console.log(JSON.stringify({error:"unavailable"}));
    }
  }
} finally {
  host.cancel();
  worker.stdin.end();
}
