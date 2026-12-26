"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp, LogOut } from "lucide-react";
import { createPortal } from "react-dom";

/** Shared session action; opening this disclosure never logs the user out. */
export function ServerUserMenu({ name, detail, initial, canLogout, onLogout, placement = "default", next = false }: {
  name: string; detail: string; initial: string; canLogout: boolean; onLogout(): Promise<void>; placement?: "default" | "sidebar" | "drawer"; next?: boolean;
}) {
  const actionsId = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; width?: number } | null>(null);
  const inFlight = useRef(false);
  const focusAction = useRef(false);
  useEffect(() => {
    if (!open || !canLogout) return;
    if (placement === "drawer" && next) popover.current?.scrollIntoView({ block: "nearest" });
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node) && !popover.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); trigger.current?.focus(); setOpen(false); } };
    const reposition = () => {
      if (placement !== "sidebar") return;
      const anchor = trigger.current?.getBoundingClientRect(), menu = popover.current;
      if (!anchor || !menu) return;
      const width = next ? Math.min(innerWidth - 16, Math.max(156, anchor.width)) : undefined;
      setPosition({
        left: Math.max(8, Math.min(anchor.left, innerWidth - (width ?? menu.offsetWidth) - 8)),
        top: Math.max(8, anchor.top - menu.offsetHeight - 6),
        width,
      });
    };
    reposition();
    document.addEventListener("pointerdown", close);
    // Consume Escape before the parent drawer's document capture handler.
    const nested = next && placement === "drawer";
    if (nested) window.addEventListener("keydown", escape, true);
    else document.addEventListener("keydown", escape, true);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    const observer = new ResizeObserver(reposition);
    if (popover.current) observer.observe(popover.current);
    if (trigger.current && next) observer.observe(trigger.current);
    return () => {
      document.removeEventListener("pointerdown", close);
      if (nested) window.removeEventListener("keydown", escape, true);
      else document.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      observer.disconnect();
    };
  }, [open, placement, next, canLogout]);
  useEffect(() => {
    if (!open || pending || !focusAction.current || (placement === "sidebar" && !position)) return;
    focusAction.current = false;
    popover.current?.querySelector("button")?.focus();
  }, [open, position, placement, pending]);
  async function logout() {
    if (inFlight.current) return;
    inFlight.current = true; setPending(true); setError("");
    try { await onLogout(); if (next) setOpen(false); }
    catch {
      focusAction.current = next;
      setError("退出未完成，请检查网络后重试。");
      setOpen(true);
    }
    finally { inFlight.current = false; setPending(false); }
  }
  const Chevron = open === (placement === "sidebar") ? ChevronDown : ChevronUp;
  const identity = <><span>{initial}</span><div><strong>{name}</strong><small>{detail}</small></div></>;
  const identityClass = placement === "sidebar" ? "ops-user" : "qc-server-identity";
  if (!canLogout) return <div className={identityClass} aria-label="当前身份">{identity}</div>;
  const actions = open && <div ref={popover} id={actionsId} className={`qc-user-popover${next ? " wn-user-popover" : ""}${placement === "sidebar" ? " qc-user-popover-portal" : ""}`}
    style={placement === "sidebar" ? { left: position?.left ?? 0, top: position?.top ?? 0, width: position?.width, visibility: position ? "visible" : "hidden" } : undefined}>
    <div className="qc-user-popover-inner">
      <button type="button" disabled={pending} onClick={() => void logout()}
        onKeyDown={event => {
          if (next && (event.key === "ArrowUp" || (event.key === "Tab" && event.shiftKey))) {
            event.preventDefault();
            trigger.current?.focus();
          }
        }}>{next && <LogOut size={17} aria-hidden="true" />}{pending ? "正在退出…" : "退出登录"}</button>
      {error && <span role="alert">{error}</span>}
    </div>
  </div>;
  return <div className={`qc-user-menu qc-user-menu-${placement}${next ? " wn-user-menu" : ""}`} ref={root}
    onPointerEnter={event => { if (!next && event.pointerType === "mouse") setOpen(true); }}
    onPointerLeave={event => { if (!next && placement !== "sidebar" && event.pointerType === "mouse" && !root.current?.contains(document.activeElement) && !error) setOpen(false); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget) && !popover.current?.contains(event.relatedTarget) && (next ? !inFlight.current : !error)) setOpen(false); }}>
    <button ref={trigger} type="button" className={identityClass} aria-label="用户菜单" title={name} aria-expanded={open}
      aria-controls={open ? actionsId : undefined} onFocus={() => { if (!next) setOpen(true); }}
      onClick={() => setOpen(next ? !open : true)}
      onKeyDown={event => {
        if (next && !open && event.key === "ArrowDown") {
          event.preventDefault();
          focusAction.current = true;
          setOpen(true);
        } else if (open && (event.key === "ArrowDown" || (event.key === "Tab" && !event.shiftKey))) {
          event.preventDefault();
          popover.current?.querySelector("button")?.focus();
        }
      }}>
      {identity}
      {next && <Chevron size={16} aria-hidden="true" />}
    </button>
    {placement === "sidebar" && typeof document !== "undefined" ? createPortal(actions, document.body) : actions}
  </div>;
}
