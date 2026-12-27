export const localMode =
  typeof document !== "undefined" &&
  document.documentElement.dataset.local === "yes";
export function sourceHeaders(): Record<string, string> {
  if (!localMode) return {};
  const q = new URLSearchParams(location.search);
  return {
    "X-Planning-Selection":
      (q.get("set") ?? "default") + "|" + (q.get("split") === "1" ? "1" : "0"),
  };
}
