import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  waitForChromiumEndpoint,
  stopOwnedChromium,
} from "./chromium-endpoint.mjs";

export async function withDeskBrowser(t, x, exercise) {
  const temp = await mkdtemp(join(tmpdir(), "next-drill-chrome-"));
  const output =
    process.env.WEAVEOPS_DRILL_EVIDENCE === "1"
      ? await mkdtemp(join(tmpdir(), "next-drill-images-"))
      : null;
  if (output) t.diagnostic("Isolated evidence " + output);
  // Chrome stores page zoom as log base 1.2. Only seed a fresh, disposable
  // profile. Never change the desktop user's browser or application data.
  if (x.nativeZoom) {
    await mkdir(join(temp, "Default"));
    await writeFile(
      join(temp, "Default", "Preferences"),
      JSON.stringify({
        partition: {
          default_zoom_level: { x: Math.log(x.nativeZoom) / Math.log(1.2) },
        },
      }),
    );
  }
  const browser = spawn(
    process.env.CHROME_PATH ?? "google-chrome",
    [
      "--headless=new",
      ...(x.nativeZoom ? ["--force-device-scale-factor=1"] : []),
      "--no-default-browser-check",
      "--no-first-run",
      "--disable-background-networking",
      "--disable-sync",
      "--disable-extensions",
      // A system proxy can forward the synthetic destination without using
      // Chrome's resolver. Keep this disposable, loopback-only drill offline.
      ...(x.offlineToolbox ? ["--no-proxy-server", "--host-resolver-rules=MAP assistant.example.invalid ~NOTFOUND"] : []),
      "--remote-debugging-port=0",
      "--user-data-dir=" + temp,
      ...(process.platform === "darwin" ? ["--use-mock-keychain"] : []),
      "about:blank",
    ],
    { stdio: "ignore", windowsHide: true },
  );
  let ws,
    session,
    id = 0;
  const pending = new Map(),
    errors = [];
  try {
    const profile = temp;
    const [port, path] = await Promise.race([
      waitForChromiumEndpoint(profile),
      new Promise((_, reject) => browser.once("error", reject)),
    ]);
    ws = new WebSocket("ws://127.0.0.1:" + port + path);
    await new Promise((r, j) => {
      ws.addEventListener("open", r, { once: true });
      ws.addEventListener("error", j, { once: true });
    });
    const command = (method, params = {}, sid = session) =>
      new Promise((r, j) => {
        pending.set(++id, { r, j });
        ws.send(JSON.stringify({ id, method, params, sessionId: sid }));
      });
    ws.addEventListener("message", ({ data }) => {
      const msg = JSON.parse(String(data)),
        p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        if (msg.error) p.j(Error(JSON.stringify(msg.error)));
        else p.r(msg.result);
      }
      if (msg.method === "Runtime.exceptionThrown")
        errors.push(msg.params.exceptionDetails.text);
    });
    const target = await command(
      "Target.createTarget",
      { url: "about:blank" },
      undefined,
    );
    session = (
      await command(
        "Target.attachToTarget",
        { targetId: target.targetId, flatten: true },
        undefined,
      )
    ).sessionId;
    await command("Page.enable");
    await command("Runtime.enable");
    await command("Network.enable");
    const evaluate = async (expression) => {
      const r = await command("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      assert.equal(
        r.exceptionDetails,
        undefined,
        JSON.stringify(r.exceptionDetails),
      );
      return r.result.value;
    };
    const login = async (username) => {
      const cookie = await x.login(username, x.origin),
        split = cookie.indexOf("=");
      await command("Network.setCookie", {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        domain: "127.0.0.1",
        path: "/",
        httpOnly: true,
      });
    };

    const until = async (expression, label) => {
      const end = performance.now() + 15000;
      while (performance.now() < end) {
        try {
          if (await evaluate(expression)) return;
        } catch (error) {
          if (
            !/Inspected target navigated or closed|Execution context was destroyed|Cannot find context with specified id/.test(
              String(error),
            )
          )
            throw error;
        }
        await pause(10);
      }
      throw Error("Timed out waiting for " + label);
    };
    const has = (text) =>
      until(
        "document.body.innerText.includes(" + JSON.stringify(text) + ")",
        text,
      );
    const visit = async (route) => {
      await evaluate("window.oldDocument=true");
      await command("Page.navigate", {
        url: x.origin + route,
      });
      await until(
        "!window.oldDocument && document.readyState==='complete'",
        "navigation",
      );
    };
    const screen = async (name) => {
      await evaluate(
        "document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))",
      );
      assert.ok(
        await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),
        name,
      );
      if (output)
        await writeFile(
          join(output, name + ".png"),
          Buffer.from(
            (await command("Page.captureScreenshot", { format: "png" })).data,
            "base64",
          ),
        );
    };

    await exercise({
      command,
      evaluate,
      until,
      login,
      has,
      screen,
      visit,
      errors,
      temp,
    });
  } finally {
    await stopOwnedChromium(browser, {
      gracefulClose: () =>
        ws?.send(JSON.stringify({ method: "Browser.close", id: ++id })),
    });
    ws?.close();
    await rm(temp, { recursive: true, force: true });
  }
}
