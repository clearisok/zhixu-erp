"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoadingState } from "@/components/foundation";
import { buildInfo } from "../../runtime/build-info";
import { loginHref } from "../login-route";

export function LoginRedirect() {
  const router = useRouter();
  useEffect(() => {
    if (buildInfo.buildId === "weaveops-next-junto-v5") {
      // Re-enter through the server. Never route an expired session into the app bundle.
      const loginDestination = location.pathname + location.search + location.hash;
      history.replaceState({ loginDestination }, "", "/login");
      window.location.reload();
      return;
    }
    router.replace(loginHref(window.location.pathname + window.location.search + window.location.hash));
  }, [router]);
  return <LoadingState label="正在前往登录页…" />;
}
