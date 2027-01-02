import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, relative, resolve, sep } from "node:path";
import type { IdentityAuthority } from "./auth/identity-authority.js";

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".rsc": "text/x-component; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".woff2": "font/woff2",
};

async function existingFile(path: string): Promise<string | null> {
  try {
    return (await stat(path)).isFile() ? path : null;
  } catch {
    return null;
  }
}

// Only these files belong to the standalone Next sign-in screen. New build outputs
// (including manifests, RSC payloads, templates and source maps) are private by default.
const loginFiles = new Set([
  "entry/login.js", "entry/login.css",
  "branding/jingwei.svg", "branding/jingwei-180.png", "branding/jingwei-192.png",
  "branding/jingwei-512.png", "branding/weaveops-home.json",
]);

export async function serveNextLogin(request: IncomingMessage, response: ServerResponse, root: string) {
  const body = await readFile(resolve(root, "entry/index.html"));
  response.writeHead(200, {
    "Content-Type": contentTypes[".html"], "Content-Length": body.length,
    "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
  });
  response.end(request.method === "HEAD" ? undefined : body);
  return true;
}

export async function serveStatic(
  request: IncomingMessage,
  response: ServerResponse,
  staticDirectory: string,
  nextIdentity?: IdentityAuthority,
  junto = false,
): Promise<boolean> {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
  } catch {
    return false;
  }
  if (pathname.includes("\0")) return false;

  const requested = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const root = resolve(staticDirectory);
  const direct = resolve(root, requested);
  if (direct !== root && !direct.startsWith(`${root}${sep}`)) return false;
  const candidates = extname(direct)
    ? [direct]
    : [direct, `${direct}.html`, resolve(direct, "index.html")];
  const file = (await Promise.all(candidates.map(existingFile))).find(Boolean) ?? null;
  if (!file) return false;

  // Check the resolved file so directory indexes, encoded paths and images share the same rule.
  const name = relative(root, file).split(sep).join("/");
  const manual = name.toLowerCase().startsWith("manual/");
  if (junto) {
    response.setHeader("Cache-Control", "private, no-store");
    if (name === "login.html" || name === "entry/index.html") return serveNextLogin(request, response, root);
    if (!loginFiles.has(name)) {
      const active = nextIdentity?.hasActiveSession
        ? await nextIdentity.hasActiveSession(request)
        : await nextIdentity?.resolve(request);
      if (!active) {
        if (!manual && name.endsWith(".html") && name !== "404.html") return serveNextLogin(request, response, root);
        response.writeHead(401);
        response.end();
        return true;
      }
    }
  } else if (manual && nextIdentity) {
    response.setHeader("Cache-Control", "private, no-store");
    if (!await nextIdentity.resolve(request)) {
      response.writeHead(401);
      response.end();
      return true;
    }
  }

  const body = await readFile(file);
  const extension = extname(file).toLowerCase();
  response.statusCode = 200;
  response.setHeader("Content-Type", contentTypes[extension] ?? "application/octet-stream");
  if (!junto && !(manual && nextIdentity)) response.setHeader(
    "Cache-Control",
    extension === ".html" || extension === ".rsc" || file.endsWith("build-info.json")
      ? "no-store, max-age=0, must-revalidate"
      : pathname.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "public, max-age=300",
  );
  response.setHeader("Content-Length", body.length);
  response.end(request.method === "HEAD" ? undefined : body);
  return true;
}
