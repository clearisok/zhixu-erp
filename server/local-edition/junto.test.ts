import { test } from "node:test";
import assert from "node:assert/strict";
import { assertJuntoBuild, juntoRequest } from "./junto.js";
import { sessionCookie } from "../auth/session.js";

const h = { host: "next.weaveops.top", "x-forwarded-proto": "https" };
const origin = "https://next.weaveops.top";

test("Junto Next only serves the explicit HTTPS tunnel domain", () => {
  // Pass the root through to the session-aware application after HTTPS validation.
  assert.equal(juntoRequest(h, "GET", "/"), "allow");
  assert.equal(juntoRequest(h, "HEAD", "/?source=home"), "allow");
  assert.equal(juntoRequest(h, "GET", "/workbench"), "allow");
  assert.equal(
    juntoRequest({ ...h, origin }, "POST", "/api/v1/auth/login"),
    "allow",
  );
  assert.equal(
    juntoRequest({ ...h, "x-forwarded-proto": "http" }, "GET", "/"),
    "https",
  );
  for (const changes of [
    { host: "junto.weaveops.top" },
    { host: "localhost:3000", "x-forwarded-host": h.host },
    { "x-forwarded-proto": undefined },
    { "x-forwarded-proto": "http, https" },
    { origin: "https://junto.weaveops.top" },
    { origin: "null" },
    { origin: "" },
  ])
    assert.equal(juntoRequest({ ...h, ...changes }, "GET", "/"), "reject");
  for (const target of ["//bad", "/\\example.org", "https://example.com"]) {
    assert.equal(juntoRequest(h, "GET", target), "reject");
  }
  assert.equal(juntoRequest(h, "POST", "/api/v1/auth/login"), "reject");
  assert.equal(
    juntoRequest({ ...h, origin, "x-forwarded-proto": "http" }, "POST", "/"),
    "reject",
  );
});

test("Junto cookies are host-only, TLS-only and distinct from Mac and legacy sessions", () => {
  const config = {
    cookieScope: "junto-next",
    secureCookies: true,
    sessionTtlSeconds: 43200,
  } as const;
  const value = sessionCookie("synthetic", config);
  assert.match(
    value,
    /^__Host-weaveops_next=synthetic; Path=\/; HttpOnly; SameSite=Strict; Secure;/,
  );
  assert.doesNotMatch(value, /Domain=/i);
  assert.throws(
    () => sessionCookie("synthetic", { ...config, secureCookies: false }),
    /insecure_junto_session/,
  );
});

test("Refuse another revision, local build, mock identity or browser data", () => {
  const commit = "abcd".repeat(10);
  const info = {
    buildId: "weaveops-next-junto-v5",
    gitCommit: commit.slice(0, 8),
    environment: "production",
    identityMode: "session",
    quoteAuthority: "server",
    masterSettingsAuthority: "server",
    orderRead: "snapshot",
    quoteWriterMode: "writable",
  };
  assertJuntoBuild(info, commit);
  for (const k of Object.keys(info))
    assert.throws(() => assertJuntoBuild({ ...info, [k]: "other" }, commit));
  assert.throws(() => assertJuntoBuild(info, commit.slice(0, 8)));
});
