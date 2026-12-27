import { useMemo, useSyncExternalStore } from "react";
import { localMode } from "./local-mode";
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
export const paths = [
  "/materials",
  "/workbench",
  "/order-center",
  "/production-scheduling",
  "/transit",
];
export function navigate(path: string, replace = false) {
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin) return;
  const formal = new URLSearchParams(location.search).get("plan") === "1";
  if (
    formal &&
    (url.pathname !== "/production-scheduling" || !url.searchParams.has("view"))
  ) {
    if (
      url.pathname === "/materials" ||
      url.pathname === "/production-scheduling"
    )
      location.assign(url.href);
    return;
  }
  if (formal) url.searchParams.set("plan", "1");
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
  if (localMode || formal) {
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
