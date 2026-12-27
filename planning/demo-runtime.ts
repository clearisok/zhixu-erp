// Device-local bindings for the isolated preview. No server session, role
// configuration, Next router, outbox or Browser storage is loaded.
import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";
import { localMode, sourceHeaders } from "./local-mode";
import type { Workbook } from "../features/next-desk/model";
import type { Input } from "./model";
import type { Result } from "./engine";
import type { demoQueue } from "./demo-queue";
export {
  exportRows,
  exportShips,
  compareFile,
} from "../features/next-desk/data.ts";
export type Demo = {
  apply: (next: Input) => void;
  selectGroup: (id: string) => void;
  p: Input;
  r: Result;
  book: Workbook;
  queue: ReturnType<typeof demoQueue>;
};
export const PreviewContext = createContext<Demo | null>(null);
export function useDemo() {
  const data = useContext(PreviewContext);
  if (!data) throw Error("缺少本机试算");
  return data;
}
// The asynchronous readers run after the demo root has committed.
let current: Demo | undefined;
export function bindDemo(demo: Demo) {
  current = demo;
  return () => {
    if (current === demo) current = undefined;
  };
}
export const demoToday = () => current?.p.today;
export function snapshot() {
  if (!current) throw Error("请重新打开本机演示");
  return current;
}
const subscribe = (fn: () => void) => {
  window.addEventListener("popstate", fn);
  window.addEventListener("demo-route", fn);
  return () => {
    window.removeEventListener("popstate", fn);
    window.removeEventListener("demo-route", fn);
  };
};
function useRoute() {
  const path = useSyncExternalStore(
    subscribe,
    () => location.pathname + location.search,
  );
  return useMemo(() => new URL(path, location.origin), [path]);
}
export function usePathname() {
  const path = useRoute().pathname;
  return path === "/" ? "/production-scheduling" : path;
}
export function useSearchParams() {
  return useRoute().searchParams;
}
const paths = [
  "/materials",
  "/workbench",
  "/order-center",
  "/production-scheduling",
  "/transit",
];
export function navigate(path: string, replace = false) {
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin) return;
  if (url.pathname === "/order-center/server-detail") {
    url.pathname = "/workbench";
    url.search = new URLSearchParams({
      focus: url.searchParams.get("id") || "",
    }).toString();
  }
  if (url.pathname === "/basic-settings/production-groups")
    url.pathname = "/production-scheduling";
  if (url.pathname === "/system-settings/production-infrastructure") {
    url.pathname = "/production-scheduling";
    url.search = "?view=6&section=3";
  }
  if (!paths.includes(url.pathname)) return;
  if (localMode) {
    const selection = new URLSearchParams(location.search);
    for (const key of ["set", "split"]) {
      const val = selection.get(key);
      if (val !== null) url.searchParams.set(key, val);
      else url.searchParams.delete(key);
    }
  }
  const to = url.pathname + url.search;
  if (replace) history.replaceState(null, "", to);
  else if (to !== location.pathname + location.search || location.hash)
    history.pushState(null, "", to);
  window.dispatchEvent(new Event("demo-route"));
  document.querySelector(".ops-workspace")?.scrollTo(0, 0);
}
const router = {
  push: navigate,
  replace: (path: string) => navigate(path, true),
  back: () => history.back(),
};
export const useRouter = () => router;
export const useProtectedRouter = useRouter;
export const useServerNavigationControls = () => null;
export const useServerNavigationProtection = () => undefined;
export const preloadServerNavigationModule = () => undefined;
export const buildInfo = {
  buildId: "weaveops-local-planning",
  environment: "preview",
};
export const nextDeskEnabled = () => true;
export const quoteAuthority = () => "server";
export const browserIdentityMode = () => "demo";
export const isEnabledServerRoute = (path: string) =>
  paths.includes(path) ||
  [
    "/basic-settings/production-groups",
    "/system-settings/production-infrastructure",
  ].includes(path);
const can = (key: string) =>
  ["order.view", "schedule.view", "style_progress.read"].includes(key);
const session = {
  status: "authenticated",
  permissions: ["order.view", "schedule.view", "style_progress.read"],
  user: {
    id: "planning-local",
    name: localMode ? "本机试排" : "本地演示",
    username: localMode ? "订单副本 · 只读" : "合成数据 · 只读",
  },
  hasPermission: can,
  invalidate: () => undefined,
  logout: async () => navigate("/production-scheduling"),
};
export const useServerSession = () => session;
export const usePermissions = () => ({ can });
export const loadSidebarPreference = () => ({ collapsed: false });
export const saveSidebarPreference = () => undefined;
export const GlobalSearchPalette = () => null;
export const Pricing = () => null;
export const Money = () => null;
export const Proposal = () => null;
export const MaterialReconciliation = () => null;
export const ServerProductionReferencePicker = () => null;
export const readProductionPlanPending = () => null;
export class ProductionPlanError extends Error {}
const unavailable = () => {
  throw new Error("本机演示不提供正式写入");
};
export const canonicalProductionCommand = unavailable;
export const acknowledgeProductionPlanPending = unavailable;
export const saveProductionPlanPending = unavailable;
export const write = unavailable;
export const productionPlanClient = new Proxy(
  {},
  {
    get(_target, method) {
      return (...args: unknown[]) => {
        const client = snapshot().queue;
        const read = Object.hasOwn(client, method)
          ? Reflect.get(client, method)
          : null;
        if (typeof read !== "function") return unavailable();
        return Reflect.apply(read, client, args);
      };
    },
  },
);
export const ServerListThumbnail = () => null;
export const DirectQuoteCreateButton = () => null;
export const createListImageLoader = unavailable;
export async function openWorkbook() {
  const first = snapshot().book;
  return { first, finish: async () => first };
}
export async function load() {
  return snapshot().book;
}
export async function json(path: string, init: RequestInit = {}) {
  if (init.method && init.method !== "GET") return unavailable();
  const [key, query = ""] = path.split("?");
  const source =
    key === "cargo/gps/materials"
      ? "materials"
      : key === "cargo/demand"
        ? "demand"
        : null;
  if (!source) throw Error("无对应的演示数据");
  const response = await fetch("/api/demo", {
    method: "POST",
    signal: init.signal,
    headers: {
      ...sourceHeaders(),
      "Content-Type": "application/json",
      "X-Planning": "1",
    },
    body: JSON.stringify({ source, query, input: snapshot().p }),
  });
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(Error(data.error), { status: response.status });
  return data;
}
