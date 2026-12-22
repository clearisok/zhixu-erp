import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  authenticate,
  issueSession,
  revokeSession,
  sessionCookie,
} from "../auth/session.ts";
import { startFulfillment } from "./next-fulfillment-fixture.mjs";

test("a restored verifier is bound to its own local copy, including after cookie renaming", async (t) => {
  const f = await startFulfillment(t);
  const {
    rows: [actor],
  } = await f.pool.query(
    "SELECT id FROM app_users WHERE active ORDER BY id LIMIT 1",
  );
  const generic = { secureCookies: false, sessionTtlSeconds: 3600 };
  const scopes = [
    generic,
    { ...generic, cookieScope: "junto-next", secureCookies: true },
    ...["edition", "trial1", "trial2"].map((cookieScope) => ({
      ...generic,
      cookieScope,
    })),
  ];
  const send = (token, scope) => ({
    headers: { cookie: sessionCookie(token, scope).split(";")[0] },
  });
  const client = await f.pool.connect();
  try {
    for (const config of scopes) {
      const token = await issueSession(client, actor.id, config);
      const req = send(token, config);
      if (config === generic) {
        const stored = "v1:" + createHash("sha256").update(token).digest("hex");
        assert.equal(
          (
            await client.query("SELECT 1 FROM app_sessions WHERE token=$1", [
              stored,
            ])
          ).rowCount,
          1,
        );
      }
      for (const other of scopes.filter((s) => s !== config)) {
        assert.equal(await authenticate(f.pool, req, other), null);
        assert.equal(
          await authenticate(f.pool, send(token, other), other),
          null,
        );
        await revokeSession(f.pool, send(token, other), other);
      }
      assert.equal(
        (await authenticate(f.pool, req, config)).internalUserId,
        String(actor.id),
      );
      await revokeSession(f.pool, req, config);
      assert.equal(await authenticate(f.pool, req, config), null);
    }
    assert.throws(
      () =>
        sessionCookie("unused", { ...generic, cookieScope: "trial1; test" }),
      /invalid_local_scope/,
    );
  } finally {
    client.release();
  }
});
