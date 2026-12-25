import { useEffect, useState } from "react";
import { useServerSession } from "@/features/server-auth";
import { fieldColumns } from "../../server/cargo/material-fields";
import { json } from "./data";
import type { Group } from "./order-group-matching";

const endpoint = "cargo/field-groups";
const key = (user: string) =>
  "zhixu.server.material.field-selection.v1." + user;
type Collection = { ownerId: string; version: number; groups: Group[] };

function restored(user: string) {
  try {
    return localStorage.getItem(key(user)) ?? "";
  } catch {
    return "";
  }
}

export function useMaterialFields(editing: boolean) {
  const session = useServerSession();
  const user = session.status === "authenticated" ? session.user.id : "";
  const [id, setId] = useState(() => restored(user));
  const [catalog, setCatalog] = useState<Collection>();
  const [revision, reload] = useState(0);
  const [error, fail] = useState("");
  const [saveError, report] = useState("");
  const [saving, pending] = useState(false);
  const refresh = () => reload((n) => n + 1);

  // Never replace the version behind an open draft. An intentional reload
  // or the visible timer picks up changes from other devices, not window focus.
  useEffect(() => {
    if (!user || editing) return;
    let controller: AbortController | undefined;
    const read = () => {
      controller?.abort();
      const stop = (controller = new AbortController());
      json(endpoint, {
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20000)]),
      })
        .then((data: Collection) => {
          if (stop.signal.aborted) return;
          if (data.ownerId !== user) {
            setCatalog(undefined);
            fail("账号已变更");
            return;
          }
          setCatalog(data);
          fail("");
        })
        .catch((e) => {
          if (stop.signal.aborted) return;
          // A transient failure during polling must not switch layouts.
          if (e.status === 401 || e.status === 403 || e.status === 404)
            setCatalog(undefined);
          fail("字段配置读取失败");
        });
    };
    read();
    const timer = setInterval(() => {
      if (!document.hidden) read();
    }, 300000);
    return () => {
      controller?.abort();
      clearInterval(timer);
    };
  }, [user, revision, editing]);

  function select(next: string) {
    setId(next);
    try {
      if (next) localStorage.setItem(key(user), next);
      else localStorage.removeItem(key(user));
    } catch {
      // The selected shortcut can still be used for this visit.
    }
  }
  async function save(groups: Group[], focus: string) {
    if (!catalog || saving) return false;
    pending(true);
    report("");
    try {
      const data: Collection = await json(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          ownerId: user,
          version: catalog.version,
          groups,
        }),
      });
      if (data.ownerId !== user) throw Error("登录账号已变更，请刷新后重试");
      setCatalog(data);
      select(focus);
      return true;
    } catch (e) {
      report(
        e instanceof Error && "status" in e
          ? e.message
          : "保存结果未核实，请重新打开字段配置",
      );
      return false;
    } finally {
      pending(false);
    }
  }
  const groups = catalog?.ownerId === user ? catalog.groups : [];
  const current = groups.find(
    (g) => g.id === id && !!fieldColumns(g.ids, false),
  );
  return {
    current,
    groups,
    select,
    save,
    restoring: !!id && !error && !catalog,
    ready: catalog?.ownerId === user,
    error,
    refresh,
    saving,
    saveError,
    resetError: () => report(""),
  };
}
