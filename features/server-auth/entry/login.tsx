import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { NextBrand } from "../../../components/foundation/weaveops-brand";
import { createAuthRequests, AuthRequestError } from "../auth-http";
import { useLoginForm } from "../components/login-form";
import { safeReturnPath } from "../login-route";
import "../../../app/login/login.css";
import "../../../app/login/next-login.css";
import "./login.css";

// Keep the return address on this history entry only. Reload preserves it,
// copying the login URL and signing in from another tab do not.
const { pathname, search, hash } = window.location;
const supplied = pathname === "/login" || pathname === "/login.html"
  ? new URLSearchParams(search).get("returnTo") ?? history.state?.loginDestination
  : pathname.replace(/\.html$/, "") + search + hash;
const target = safeReturnPath(typeof supplied === "string" ? supplied : null, "/");
history.replaceState({ loginDestination: target }, "", "/login");
const auth = createAuthRequests();

function SignIn() {
  const [status, setStatus] = useState<"checking" | "error" | "anonymous">("checking");
  useEffect(() => {
    if (status !== "checking") return;
    let current = true;
    void auth.getMe().then(
      () => { if (current) location.replace(target); },
      (failure) => {
        if (current) setStatus(failure instanceof AuthRequestError && failure.status === 401 ? "anonymous" : "error");
      },
    );
    return () => { current = false; };
  }, [status]);

  const { form } = useLoginForm(async (username, password, remember) => {
    await auth.login(username, password, remember);
    // Confirm the browser accepted the session cookie before loading the application.
    await auth.getMe();
    location.replace(target);
  }, status === "anonymous", "登录 WeaveOps");

  return <main className="zx-login wn-login">
    <section className="zx-login-panel" aria-labelledby="login-heading">
      <div className="zx-login-form-wrap">
        <NextBrand />
        <h2 id="login-heading">登录</h2>
        {status === "checking" ? <p className="zx-login-state" role="status">正在确认登录状态…</p>
          : status === "error" ? <div className="zx-login-state" role="alert">
            暂时无法确认登录状态，请检查网络后重试。
            <button className="zx-login-submit" type="button" onClick={() => setStatus("checking")}>重新连接</button>
          </div> : form}
      </div>
    </section>
  </main>;
}

createRoot(document.getElementById("login")!).render(<SignIn />);
