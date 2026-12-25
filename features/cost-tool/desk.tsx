import { useEffect, useState, type ReactNode } from "react";
import {
  Boxes,
  Calculator,
  CalendarRange,
  ClipboardList,
  ExternalLink,
  Landmark,
  Layers,
  LayoutDashboard,
  Menu,
  Monitor,
  ReceiptText,
  Search,
  Shirt,
  Truck,
  Workflow,
} from "lucide-react";
import { Drawer } from "../../components/foundation/drawer";
import { useResponsiveMode } from "../../components/foundation/responsive";
import { Kbd } from "../next-desk/board/kbd";

// The production shell requires an authenticated session. This local frame
// uses its layout, breakpoints and slots without mounting any server clients.
const modules = [
  ["跟单台", LayoutDashboard],
  ["订单流程", Workflow],
  ["报价中心", Calculator],
  ["订单中心", ClipboardList],
  ["物料追踪", Boxes],
  ["生产排单", CalendarRange],
  ["出运批次", Truck],
  ["成本核算", ReceiptText],
  ["关账中心", Landmark],
  ["款式档案", Shirt],
] as const;

function focusQuery() {
  const input = document.querySelector<HTMLInputElement>("#cost-query");
  if (input && !input.disabled) {
    input.focus();
    input.select();
  }
}

export function CostDesk({
  actions,
  children,
  unit,
  changeUnit,
  blocked,
}: {
  actions: ReactNode;
  children: ReactNode;
  unit?: boolean;
  changeUnit: (v: boolean) => void;
  blocked: boolean;
}) {
  const mode = useResponsiveMode();
  const touch = mode === "mobile" || mode === "tablet";
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const jump = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k" &&
        !document.querySelector('[role="dialog"]')
      ) {
        event.preventDefault();
        focusQuery();
      }
    };
    window.addEventListener("keydown", jump);
    return () => window.removeEventListener("keydown", jump);
  }, []);

  const nav = (
    <nav
      aria-label="主导航"
      className={touch ? "ops-touch-navigation" : undefined}
    >
      {modules.map(([label, Icon]) => {
        const active = label === "成本核算";
        return (
          <button
            type="button"
            key={label}
            disabled={!active}
            className={active ? "active" : undefined}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            title={active ? label : label + " · 本机版仅开放成本核算"}
            onClick={() => {
              if (touch) setMenu(false);
              else document.querySelector(".cost-scroll-main")?.scrollTo(0, 0);
            }}
          >
            <span>
              <Icon />
            </span>
            <b>{label}</b>
          </button>
        );
      })}
      <div className="ops-nav-item">
        <a
          href="/"
          target="_blank"
          rel="noreferrer"
          className="wn-manual"
          aria-label="打开独立版"
          title="打开独立版"
        >
          <ExternalLink size={18} />
          <b>打开独立版</b>
        </a>
      </div>
    </nav>
  );
  return (
    <main
      className="ops-shell qc-app-shell cost-next"
      data-next-desk="yes"
      data-responsive-mode={mode}
      data-sidebar-state={collapsed ? "collapsed" : "expanded"}
    >
      {!touch && (
        <aside className="ops-sidebar">
          <div className="wn-brand">
            <i>
              <Layers size={23} />
            </i>
            <b>WeaveOps</b>
          </div>
          <button
            type="button"
            className="wf-find"
            aria-label="查找款号"
            title="查找款号 (⌘ K)"
            disabled={blocked}
            onClick={focusQuery}
          >
            <Search size={17} />
            <b>查找款号</b>
            <Kbd>⌘ K</Kbd>
          </button>
          {nav}
          {mode !== "compact" && (
            <button
              type="button"
              className="ops-sidebar-toggle"
              aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
              onClick={() => setCollapsed(!collapsed)}
            >
              <span aria-hidden="true">{collapsed ? "›" : "‹"}</span>
              <b>{collapsed ? "展开" : "收起侧边栏"}</b>
            </button>
          )}
          <div className="qc-user-menu">
            <div className="ops-user" title="织序 · 本机版">
              <span>
                <Monitor size={16} />
              </span>
              <div>
                <strong>本机版</strong>
                <small>艾诺科只读</small>
              </div>
            </div>
          </div>
        </aside>
      )}
      <section className="ops-workspace">
        <header className="ops-topbar">
          {touch && (
            <button
              type="button"
              className="ops-mobile-menu-trigger"
              aria-expanded={menu}
              aria-label="打开主导航"
              onClick={() => setMenu(true)}
            >
              <Menu size={20} />
            </button>
          )}
          <div className="ops-topbar-heading">
            <div className="ops-topbar-title">
              <strong role="heading" aria-level={1}>
                成本核算
              </strong>
            </div>
          </div>
          {unit !== undefined && (
            <div className="ops-page-views">
              <div className="wn-tabs" role="group" aria-label="金额口径">
                <button aria-pressed={unit} onClick={() => changeUnit(true)}>
                  单件成本
                </button>
                <button aria-pressed={!unit} onClick={() => changeUnit(false)}>
                  总金额
                </button>
              </div>
            </div>
          )}
          <div className="topbar-actions">
            <div className="ops-page-actions">
              <div className="wn-tools">{actions}</div>
            </div>
          </div>
        </header>
        <div className="cost-ledger">{children}</div>
      </section>
      <Drawer
        open={touch && menu}
        title="织序 · 本机版"
        placement="left"
        className="ops-navigation-drawer"
        onClose={() => setMenu(false)}
      >
        {touch && nav}
      </Drawer>
    </main>
  );
}
