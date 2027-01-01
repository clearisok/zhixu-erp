"use client";
import { createContext, useCallback, useEffect, useState } from "react";
import type { ServerSessionUser } from "@/features/server-auth";
import { toolbox, type VisibleTool, type ToolEntry } from "./catalog";

type Directory = {
  status: "loading" | "ready" | "changed" | "failed" | "off";
  entries: VisibleTool[];
};
const empty: Directory = { status: "ready", entries: [] };
const pending: Directory = { status: "loading", entries: [] };
export const ToolboxContext = createContext<Directory & { retry: () => void }>({
  ...empty,
  retry: () => {},
});

async function readDirectory(userId: string, signal: AbortSignal): Promise<Directory> {
  const response = await fetch("/api/v1/toolbox", {
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (response.status === 401) return { status: "changed", entries: [] };
  if (response.status === 204) return { status: "off", entries: [] };
  if (response.status === 403) return empty;
  if (!response.ok) throw Error("toolbox_unavailable");
  const data: { userId: string; entries: ToolEntry[] } = await response.json();
  if (!data.userId) throw Error("invalid_toolbox_user");
  if (data.userId !== userId) return { status: "changed", entries: [] };
  if (!Array.isArray(data.entries)) throw Error("invalid_toolbox");
  const entries: VisibleTool[] = [];
  for (const tool of toolbox) {
    const entry = data.entries.find((row) => row.id === tool.id);
    if (!entry) continue;
    if (!["available", "disabled", "unconfigured"].includes(entry.state))
      throw Error("invalid_toolbox_entry");
    entries.push({ ...tool, state: entry.state, site: entry.site === true ? true : undefined });
  }
  return { status: "ready", entries };
}

// One directory for the shell, search results and page. Never persist it in the browser.
export function useToolboxDirectory(user: ServerSessionUser | null) {
  const [revision, request] = useState(0);
  const retry = useCallback(() => request((n) => n + 1), []);
  const [result, set] = useState<{ owner: ServerSessionUser; revision: number; data: Directory }>();
  useEffect(() => {
    if (!user) return;
    let controller: AbortController | undefined;
    let timer: number | undefined;
    let off = false;
    const load = () => {
      if (off || document.hidden) return;
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      readDirectory(user.id, signal)
        .catch((): Directory => ({ status: "failed", entries: [] }))
        .then((data) => {
          if (signal.aborted) return;
          off = data.status === "off";
          set({ owner: user, revision, data });
        });
    };
    load();
    const schedule = () => {
      window.clearTimeout(timer);
      if (!off && !document.hidden) timer = window.setTimeout(load, 50);
    };
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("focus", schedule);
    return () => {
      controller?.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("focus", schedule);
    };
  }, [user, revision]);
  const data = !user
    ? empty
    : result?.owner === user && result.revision === revision
      ? result.data
      : pending;
  if (data.status === "off") return { ...empty, retry };
  return { ...data, retry };
}
