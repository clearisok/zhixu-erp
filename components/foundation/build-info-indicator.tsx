"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { nextDeskEnabled } from "../../features/quote-center/authority/quote-authority";
import { useServerSession } from "../../features/server-auth";
import { buildInfo } from "../../features/runtime/build-info";

export function BuildInfoIndicator() {
  const path = usePathname();
  const session = useServerSession();
  useEffect(() => {
    console.info([
      "织序ERP",
      `Environment: ${buildInfo.environment}`,
      `Build ID: ${buildInfo.buildId}`,
      `Git Commit: ${buildInfo.gitCommit}`,
      `Build Time: ${buildInfo.buildTime}`,
    ].join("\n"));
  }, []);

  if (path === "/login" || (nextDeskEnabled() && session.status !== "authenticated")) return null;
  const environmentLabel = nextDeskEnabled() ? (buildInfo.buildId === "weaveops-next-junto-v5" ? "NEXT" : "LOCAL") : buildInfo.environment === "development" ? "DEV" : "PROD";
  return <output
    className="zhixu-build-indicator"
    aria-label={`当前运行版本：${environmentLabel}，提交 ${buildInfo.gitCommit}，构建 ${buildInfo.buildId}`}
    title={`${environmentLabel} · ${buildInfo.buildId} · ${buildInfo.buildTime}`}
  >
    {environmentLabel} · {buildInfo.gitCommit}
  </output>;
}
