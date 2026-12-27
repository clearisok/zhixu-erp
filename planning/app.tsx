import { createRoot } from "react-dom/client";
import { Workbench, type Offline } from "./workbench";
import { localMode, sourceHeaders } from "./local-mode";
import { DemoShell } from "./demo-shell";
import type { Portfolio } from "./local-catalog";
import { sample } from "./sample.ts";
import "../app/globals.css";
import "../app/quote-center/quote-center.css";
import "../app/order-center/order-center.css";
import "../app/production-scheduling/production-scheduling.css";
import "../app/next-desk.css";
import "../app/foundation.css";
export async function post(path: string, body: unknown) {
  const response = await fetch("/api/" + path, {
    method: "POST",
    headers: {
      ...sourceHeaders(),
      "Content-Type": "application/json",
      "x-planning": "1",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw Error((await response.json()).error || "本地请求失败");
  return response;
}

const offline: Offline = {
  Shell: DemoShell,
  post,
  async history(before) {
    const res = await fetch(
      "/api/history" + (before ? "?before=" + before : ""),
      { headers: sourceHeaders() },
    );
    if (!res.ok) throw Error("无法加载本地方案");
    return res.json();
  },
};
const root = createRoot(document.getElementById("root")!);
if (!localMode) root.render(<Workbench offline={offline} base={sample()} />);
else {
  root.render(
    <div role="status" className="local-error">
      正在读取本机订单副本…
    </div>,
  );
  fetch("/api/local", { headers: sourceHeaders() })
    .then(async (res) => {
      if (!res.ok) throw Error((await res.json()).error || "无法加载副本");
      const portfolio: Portfolio = await res.json();
      root.render(
        <Workbench
          offline={offline}
          base={portfolio.input}
          portfolio={portfolio}
        />,
      );
    })
    .catch((e) =>
      root.render(
        <main className="local-error" role="alert">
          <h2>未能打开本机副本试排</h2>
          <p>{e.message}</p>
          <a href="/production-scheduling?view=0">返回推荐组合</a>
        </main>,
      ),
    );
}
