"use client";
import { useState, useEffect } from "react";
import {
  createServerAuthClient,
  useServerSession,
} from "@/features/server-auth";

// A different tab may have signed in as another user. Check the session once
// for the whole ledger, independently of its tables, filters and private drafts.
export function useLedgerAccess(enabled: boolean) {
  const { user, permissions } = useServerSession();
  const [error, fail] = useState("");
  useEffect(() => {
    if (!enabled || !user || error) return;
    let pending: AbortController | undefined;
    let timer: number | undefined;
    const verify = async () => {
      const stop = (pending = new AbortController());
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(20000)]);
      const client = createServerAuthClient({
        fetchImpl: (url, init) => fetch(url, { ...init, signal }),
      });
      try {
        const [actor, grants] = await Promise.all([
          client.getMe(),
          client.getPermissions(),
        ]);
        if (stop.signal.aborted) return;
        if (actor.id !== user.id) fail("登录已变更，请重新核对登录状态");
        else if (
          permissions.length !== grants.length ||
          permissions.some((p) => !grants.includes(p))
        )
          fail("登录或权限已变更，请重新核对登录状态");
      } catch (e) {
        if (stop.signal.aborted) return;
        const status = (e as { status?: number }).status;
        fail(
          status === 401 || status === 403
            ? "登录或权限已变更，请重新登录后查看。"
            : "未能核实登录状态，请重试",
        );
      }
    };
    const check = () => {
      if (document.hidden) return;
      pending?.abort();
      window.clearTimeout(timer);
      timer = window.setTimeout(verify, 50);
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      pending?.abort();
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [enabled, user, permissions, error]);
  return error;
}
