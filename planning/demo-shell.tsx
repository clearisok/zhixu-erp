import {
  useState,
  useCallback,
  useRef,
  useLayoutEffect,
  useMemo,
  type ReactNode,
} from "react";
import {
  AppShell,
  NextHeader,
  PersistentServerAppShell,
} from "../components/foundation/app-shell";
import { Button } from "../components/foundation/button";
import { MaterialDesk } from "../features/next-desk/material-desk";
import { ServerProductionSchedulingPage } from "../features/production-scheduling/components/server-production-scheduling-page";
import { Orders } from "../features/next-desk/boards";
import { boardOrders } from "./demo-board";
import { Desk } from "../features/next-desk/desk";
import {
  PreviewContext,
  bindDemo,
  navigate,
  usePathname,
  useSearchParams,
} from "./demo-runtime";
import type { Portfolio } from "./local-catalog";
import { LocalPicker } from "./local-picker";
import { demoQueue } from "./demo-queue";
import { demoWorkbook } from "./demo-workbook";
import type { Input } from "./model";
import type { Result } from "./engine";

export function DemoShell({
  p,
  r,
  children,
  update,
  baseline,
  portfolio,
}: {
  p: Input;
  r: Result;
  update: (next: Input) => void;
  baseline: Input;
  portfolio?: Portfolio;
  children: ReactNode;
}) {
  const path = usePathname(),
    query = useSearchParams();
  const selected = useRef("");
  const [revision, refresh] = useState(0);
  const snapshot = useMemo(
    () => ({ p, r, queue: demoQueue(p, r), book: demoWorkbook(p, r) }),
    [p, r],
  );
  const selectGroup = useCallback((id: string) => {
    selected.current = id;
  }, []);
  const apply = useCallback(
    (next: Input) => {
      if (
        path === "/production-scheduling" &&
        !query.has("view") &&
        selected.current
      )
        navigate(
          "/production-scheduling?group=" +
            encodeURIComponent(selected.current),
          true,
        );
      update(next);
    },
    [path, query, update],
  );
  const demo = useMemo(
    () => ({ ...snapshot, apply, selectGroup }),
    [snapshot, apply, selectGroup],
  );
  useLayoutEffect(() => bindDemo(demo), [demo]);
  const order = query.get("order") || query.get("focus") || "";
  const plan = path === "/production-scheduling" && query.has("view");
  const production = path === "/production-scheduling" && !plan;
  const materials = path === "/materials";
  const transit = path === "/transit";
  const orderList = path === "/order-center";
  const title =
    production || plan
      ? "生产排单"
      : materials
        ? "物料追踪"
        : orderList
          ? "订单中心"
          : transit
            ? "出运批次"
            : "跟单台";
  useLayoutEffect(() => {
    document.title = title + " · 织序 Next 本地演示";
  }, [title]);
  const launch = (view: number) => {
    const focus = snapshot.book.orders.find((o) => o.id === order);
    const owner = p.orders.find((o) => o.contract === focus?.salesContractNo);
    const segment = p.segments.find((t) =>
      production ? t.group === selected.current : t.order === owner?.id,
    );
    const params = new URLSearchParams({ view: String(view) });
    if (segment && view === 6) params.set("segment", segment.id);
    navigate("/production-scheduling?" + params);
  };
  return (
    <PreviewContext.Provider value={demo}>
      <PersistentServerAppShell scope="local-planning" title={title}>
        {production ? (
          <ServerProductionSchedulingPage key={r.time} />
        ) : transit || path === "/workbench" ? (
          <Desk key={path + r.time} page={transit ? "transit" : "workbench"} />
        ) : (
          <AppShell title={title}>
            {orderList ? (
              <div className="wn">
                <Orders
                  key={r.time}
                  items={boardOrders(
                    p,
                    snapshot.book.orders,
                    portfolio?.catalog,
                  )}
                  open={(o) =>
                    navigate("/workbench?focus=" + encodeURIComponent(o.id))
                  }
                  state={(o) => o.billNo || "待核"}
                  alerts={(o) => (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        navigate("/materials?order=" + encodeURIComponent(o.id))
                      }
                    >
                      物料追踪
                    </Button>
                  )}
                />
              </div>
            ) : materials ? (
              <div className="wn">
                <MaterialDesk
                  key={order + ":" + revision}
                  orders={snapshot.book.orders}
                  orderId={order}
                />
              </div>
            ) : (
              children
            )}
          </AppShell>
        )}
        <NextHeader>
          {portfolio && (
            <LocalPicker source={portfolio} dirty={p !== baseline} />
          )}
          <span className="demo-label">
            {portfolio
              ? "副本试排 · " + p.today.slice(5).replace("-", "/")
              : "合成数据"}
            {p !== baseline ? " · 模拟修改" : ""}
          </span>
          {!plan && (
            <>
              {p !== baseline && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    refresh((n) => n + 1);
                    apply(baseline);
                  }}
                >
                  恢复原方案
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => launch(transit ? 4 : 0)}
              >
                {transit ? "分批出运建议" : "动态齐套"}
              </Button>
              <Button onClick={() => launch(6)}>情景模拟</Button>
            </>
          )}
        </NextHeader>
      </PersistentServerAppShell>
    </PreviewContext.Provider>
  );
}
