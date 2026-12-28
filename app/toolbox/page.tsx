"use client";
import { useContext, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, FileCheck2, FileUp, ListChecks } from "lucide-react";
import { AppShell, NextHeader } from "@/components/foundation/app-shell";
import { ErrorState, LoadingState } from "@/components/foundation";
import { useServerSession } from "@/features/server-auth";
import { browserIdentityMode } from "@/features/server-auth/identity-mode";
import { nextDeskEnabled, quoteAuthority } from "@/features/quote-center/authority/quote-authority";
import { ToolboxContext } from "@/features/toolbox/directory";
import type { VisibleTool } from "@/features/toolbox/catalog";
import "./toolbox.css";

const icons = { file: FileUp, list: ListChecks, check: FileCheck2 };
const groups = [
  { id: "upload", title: "单据上传" },
  { id: "reconcile", title: "对账助手" },
];

function Action({ tool, focused }: { tool: VisibleTool; focused: boolean }) {
  const Icon = icons[tool.icon];
  const available = tool.state === "available";
  const id = "tool-" + tool.id;
  useEffect(() => {
    if (focused) document.getElementById(id)?.focus();
  }, [focused, id]);
  return (
    <a
      id={id}
      className="toolbox-row"
      data-selected={focused}
      href={available ? (tool.site ? tool.path : "/api/v1/toolbox/open/" + tool.id) : undefined}
      aria-disabled={!available || undefined}
      tabIndex={available ? undefined : -1}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
    >
      <span className="toolbox-icon" data-icon={tool.icon}>
        <Icon size={23} aria-hidden="true" />
      </span>
      <span className="toolbox-label">
        <strong>{tool.title}</strong>
        <small>
          {available
            ? tool.detail
            : tool.state === "disabled"
              ? "入口已停用"
              : tool.site
                ? "站内工具暂不可用"
                : "入口地址未配置或无效"}
        </small>
      </span>
      {available && (
        <span className="toolbox-open">
          <span aria-hidden="true">打开</span>
          <span className="sr-only">在新标签页打开</span>
          <ArrowUpRight size={17} aria-hidden="true" />
        </span>
      )}
    </a>
  );
}

function Directory() {
  const { entries, status, retry } = useContext(ToolboxContext);
  const { refresh } = useServerSession();
  const selected = useSearchParams().get("tool");
  useEffect(() => {
    if (status === "changed") void refresh();
  }, [status, refresh]);
  if (status === "failed")
    return (
      <ErrorState title="无法读取工具箱" description="请检查网络连接后重试。" onRetry={retry} />
    );
  if (status !== "ready") return <LoadingState label="正在核对工具权限" />;
  if (!entries.length)
    return (
      <p className="wn-empty" role="alert">
        当前账号没有可用的工具权限
      </p>
    );
  return (
    <div className="wn toolbox">
      <NextHeader>
        <span className="toolbox-hint">
          <ArrowUpRight size={15} aria-hidden="true" />
          新标签页打开
        </span>
      </NextHeader>
      {groups.map((group) => {
        const items = entries.filter((tool) => tool.group === group.id);
        if (!items.length) return null;
        return (
          <div key={group.id}>
            <h2 id={"group-" + group.id}>{group.title}</h2>
            <section aria-labelledby={"group-" + group.id}>
              {items.map((tool) => (
                <Action key={tool.id} tool={tool} focused={selected === tool.id} />
              ))}
            </section>
          </div>
        );
      })}
    </div>
  );
}

export default function ToolboxPage() {
  const session = useServerSession();
  if (
    !nextDeskEnabled() ||
    quoteAuthority() !== "server" ||
    browserIdentityMode() !== "session" ||
    session.status !== "authenticated"
  )
    return null;
  return (
    <AppShell title="工具箱">
      <Directory />
    </AppShell>
  );
}
