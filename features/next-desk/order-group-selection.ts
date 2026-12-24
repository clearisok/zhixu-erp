import { useEffect, useState } from "react";
import { useServerSession } from "@/features/server-auth";
import { json } from "./data";
import type { Group, GroupOrder } from "./order-group-editor";

type Catalog = {
  ownerId: string;
  scopeHash: string;
  version: number;
  groups: Group[];
  orders: GroupOrder[];
};
export type MaterialScope = {
  orderId: string;
  orderGroupId?: string;
  orderGroupVersion?: string;
};
const endpoint = "cargo/order-groups";
const key = (user: string) => "zhixu.server.material.group-selection.v1." + user;
export const free = "ungrouped";

// Only opaque IDs are a device preference. Membership is always read from the server.
function restored(user: string): string[] {
  try {
    const raw = localStorage.getItem(key(user));
    if (raw === null) return [];
    const ids: unknown = JSON.parse(raw);
    if (Array.isArray(ids) && ids.every((s) => typeof s === "string"))
      return [...new Set<string>(ids)];
  } catch {
    // A blocked preference store or malformed value must not expand the query.
  }
  return ["invalid"];
}
export function scopeParams(p: URLSearchParams, scope: MaterialScope) {
  if (scope.orderId) p.set("orderId", scope.orderId);
  else if (scope.orderGroupId && scope.orderGroupVersion) {
    p.set("orderGroupId", scope.orderGroupId);
    p.set("orderGroupVersion", scope.orderGroupVersion);
  }
}
export function inGroups(c: Catalog, ids: string[]) {
  if (!ids.length) return c.orders;
  const other = ids.length === 1 && ids[0] === free;
  const picked = new Set(ids);
  const members = new Set(c.groups.flatMap((g) => (other || picked.has(g.id) ? g.ids : [])));
  return c.orders.filter((o) => members.has(o.id) !== other);
}
export function usePersonalGroups(orderId: string) {
  const session = useServerSession();
  const user = session.status === "authenticated" ? session.user.id : "";
  const [catalog, update] = useState<Catalog>();
  const [ids, setIds] = useState(() => (orderId ? [] : restored(user)));
  const [error, fail] = useState("");
  const [warning, warn] = useState("");
  const [ticket, reload] = useState(0);
  const [editing, edit] = useState(false);
  const [saving, savePending] = useState(false);
  const [saveError, report] = useState("");
  const [outside, peek] = useState<{ order: GroupOrder; q: string }>();
  const refresh = () => reload((v) => v + 1);

  useEffect(() => {
    if (orderId || !user) return;
    let pending: AbortController | undefined;
    const read = () => {
      if (document.hidden) return;
      pending?.abort();
      const stop = (pending = new AbortController());
      json(endpoint, { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20000)]) })
        .then((data: Catalog) => {
          if (stop.signal.aborted) return;
          if (data.ownerId !== user) {
            edit(false);
            peek(undefined);
            update(undefined);
            fail("登录已变更，请重新打开物料追踪");
            return;
          }
          // Keep the editor's original version for the compare-and-swap.
          // A focus refresh may verify the identity, never rebase a draft.
          if (!editing) update(data);
          fail("");
        })
        .catch((e) => {
          if (stop.signal.aborted) return;
          if (editing && e.status !== 401 && e.status !== 403) {
            report("未能核对订单组，请联网后重试");
            return;
          }
          edit(false);
          peek(undefined);
          update(undefined);
          fail(e.name === "TimeoutError" ? "订单组读取超时" : e.message || "无法读取订单组");
        });
    };
    read();
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    const timer = window.setInterval(read, 300000);
    return () => {
      pending?.abort();
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
      window.clearInterval(timer);
    };
  }, [user, orderId, ticket, editing]);

  const choose = (next: string[]) => {
    setIds(next);
    peek(undefined);
    try {
      localStorage.setItem(key(user), JSON.stringify(next));
      warn("");
    } catch {
      warn("本设备无法记住所选组");
    }
  };
  const save = async (groups: Group[], focus: string) => {
    if (!catalog || saving) return false;
    savePending(true);
    report("");
    try {
      const data: Catalog = await json(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
        body: JSON.stringify({
          ownerId: user,
          version: catalog.version,
          scopeHash: catalog.scopeHash,
          groups,
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (data.ownerId !== user) throw Error("登录已变更，请重新打开物料追踪");
      update(data);
      choose(focus ? [focus] : []);
      edit(false);
      return true;
    } catch (e) {
      const error = e as { status?: number; message: string };
      if (error.status === 401 || error.status === 403) {
        edit(false);
        update(undefined);
        fail("登录或权限已变更");
      } else {
        report(
          error.status === 409
            ? "订单范围或分组已变更，本次未覆盖。取消后将重新读取。"
            : error.status
              ? error.message
              : "未能确认保存结果，请取消后重新核对",
        );
      }
      return false;
    } finally {
      savePending(false);
    }
  };

  const invalid =
    !!catalog &&
    !(ids.length === 1 && ids[0] === free) &&
    ids.some((id) => !catalog.groups.some((g) => g.id === id));
  const single = orderId || outside?.order.id || "";
  const scope: MaterialScope =
    !single && catalog && ids.length
      ? { orderId: "", orderGroupId: ids.join(","), orderGroupVersion: String(catalog.version) }
      : { orderId: single };
  const ready = !!orderId || (!!catalog && !invalid);
  return {
    catalog,
    scope,
    ready,
    ids,
    choose,
    invalid,
    error,
    warning,
    refresh,
    editing,
    saving,
    saveError,
    save,
    outside,
    peek,
    start: () => {
      report("");
      edit(true);
    },
    cancel: () => {
      if (!saving) edit(false);
    },
  };
}
export type PersonalGroups = ReturnType<typeof usePersonalGroups>;
