"use client";

import { useEffect, useState } from "react";
import { Button, PageContainer } from "@/components/foundation";
import { NextHeader } from "@/components/foundation/app-shell";
import { useServerSession } from "@/features/server-auth";
import { useLedgerAccess } from "@/features/next-desk/use-ledger-access";
import { json } from "@/features/next-desk/data";
import { Workbench } from "@/planning/workbench";
import type { Portfolio } from "@/planning/local-catalog";

// Keep edits private to this page. When a newer basis arrives, stop presenting
// the old advice instead of silently mixing a new lot into the edited plan.
export default function DynamicPlanning({ selection }: { selection: string }) {
  const session = useServerSession();
  const accessError = useLedgerAccess(true);
  const [current, set] = useState<Portfolio>();
  const [error, fail] = useState("");
  const [retry, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let running = false,
      version = "";
    async function read() {
      if (running || controller.signal.aborted) return;
      running = true;
      try {
        const data: Portfolio = await json("cargo/gps/planning?" + selection, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (version && data.input.version !== version) {
          controller.abort();
          fail("物料、到厂或订单依据已更新，原建议已失效。请重新试排。");
          return;
        }
        if (!version) {
          version = data.input.version;
          set(data);
        }
      } catch (e) {
        if (controller.signal.aborted) return;
        controller.abort();
        if ((e as { status?: number }).status === 401) session.invalidate();
        fail((e as Error).message || "读取试排依据失败");
      } finally {
        running = false;
      }
    }
    const check = () => {
      if (!document.hidden) void read();
    };
    void read();
    const timer = setInterval(check, 60000);
    window.addEventListener("focus", check);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [session, selection, retry]);
  if (accessError)
    return (
      <PageContainer>
        <p role="alert">{accessError}</p>
        <Button onClick={() => location.reload()}>重新核对登录状态</Button>
      </PageContainer>
    );
  if (error || !current)
    return (
      <PageContainer>
        <NextHeader slot="views">
          <div className="wn-tabs">
            <button onClick={() => location.assign("/production-scheduling")}>
              生产组
            </button>
            <button aria-pressed>动态齐套</button>
          </div>
        </NextHeader>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <Button
              onClick={() => {
                set(undefined);
                fail("");
                refresh((n) => n + 1);
              }}
            >
              重新试排
            </Button>
            {selection && (
              <Button
                variant="secondary"
                onClick={() =>
                  location.assign("/production-scheduling?plan=1&view=0")
                }
              >
                返回默认选单
              </Button>
            )}
          </>
        ) : (
          <p role="status">正在核对订单与物料…</p>
        )}
      </PageContainer>
    );
  return (
    <Workbench
      key={current.input.version}
      base={current.input}
      portfolio={current}
    />
  );
}
