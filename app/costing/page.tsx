"use client";
import { useState } from "react";
import { AppShell, NextHeader } from "@/components/foundation/app-shell";
import { CostWorkspace, type CostFrameProps } from "@/features/cost-tool/main";
import { costingPermissions } from "@/features/cost-tool/access";
import { useLedgerAccess } from "@/features/next-desk/use-ledger-access";
import { nextDeskEnabled } from "@/features/quote-center/authority/quote-authority";
import { useServerSession } from "@/features/server-auth";
import { browserIdentityMode } from "@/features/server-auth/identity-mode";
import "@/features/cost-tool/cost.css";
import "@/features/cost-tool/desk.css";

function CostFrame({ actions, views, children }: CostFrameProps) {
  return (
    <>
      <NextHeader slot="views">{views}</NextHeader>
      <NextHeader>
        <div className="wn-tools cost-actions">{actions}</div>
      </NextHeader>
      <div className="cost-next">
        <div className="cost-ledger">{children}</div>
      </div>
    </>
  );
}

function SessionCosting({ userId }: { userId: string }) {
  const check = useLedgerAccess(true);
  const [denied, setDenied] = useState("");
  if (check || denied)
    return (
      <p className="wn-empty" role="alert">
        {check || denied}
      </p>
    );
  return <CostWorkspace Frame={CostFrame} userId={userId} denied={setDenied} />;
}

export default function Page() {
  const session = useServerSession();
  if (!nextDeskEnabled() || session.status !== "authenticated") return null;
  const allowed =
    browserIdentityMode() === "session" &&
    costingPermissions.every((p) => session.hasPermission(p));
  return (
    <AppShell title="成本核算">
      {allowed ? (
        <SessionCosting
          key={session.user.id + session.permissions.join(",")}
          userId={session.user.id}
        />
      ) : (
        <p className="wn-empty" role="alert">
          当前账号没有整款成本核算权限
        </p>
      )}
    </AppShell>
  );
}
