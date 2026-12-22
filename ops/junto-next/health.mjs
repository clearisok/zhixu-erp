import { get } from "node:http";
get(
  {
    host: "127.0.0.1",
    port: 3000,
    path: "/__edition_ready",
    headers: { Host: "next.weaveops.top", "X-Forwarded-Proto": "https" },
    signal: AbortSignal.timeout(3000),
  },
  (response) => {
    let text = "";
    response.on("data", (chunk) => {
      text += chunk;
    });
    response.on("end", () => {
      process.exitCode =
        response.statusCode === 200 && text === "ready" ? 0 : 1;
    });
  },
).on("error", () => {
  process.exitCode = 1;
});
