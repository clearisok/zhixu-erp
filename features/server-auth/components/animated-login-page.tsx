"use client";
import { useEffect, useRef, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { useServerSession } from "./server-session-provider";
import { useLoginForm } from "./login-form";
import { browserIdentityMode } from "../identity-mode";
import { safeLoginReturnTo } from "../login-route";
import { invoiceReviewPath, toolbox } from "@/features/toolbox/catalog";
import { buildInfo } from "../../runtime/build-info";
import { NextBrand } from "../../../components/foundation/weaveops-brand";
import { nextDeskEnabled, quoteAuthority } from "../../quote-center/authority/quote-authority";

export function AnimatedLoginPage() {
  const session = useServerSession();
  const router = useRouter();
  const root = useRef<HTMLElement>(null);
  const next = nextDeskEnabled();
  const junto = next && buildInfo.buildId === "weaveops-next-junto-v5";
  const loginLabel = junto ? "登录 WeaveOps" : "登录织序";
  useEffect(() => {
    if (junto) document.title = "登录 · WeaveOps Next";
  }, [junto]);
  const localMode = browserIdentityMode() === "local-single-user" || quoteAuthority() !== "server";
  useEffect(() => {
    if (session.status !== "authenticated" || localMode) return;
    const target = safeLoginReturnTo(new URLSearchParams(window.location.search).get("returnTo"));
    if (junto && (target === invoiceReviewPath || toolbox.some((tool) => tool.path === target))) window.location.replace(target);
    else router.replace(target);
  }, [session.status, localMode, router, junto]);
  const { form, eyesClosed, submitting, usernameFocused, revealed } = useLoginForm(
    session.login, session.status === "anonymous" && !localMode, loginLabel,
    !next && <span className="zx-login-helper">忘记密码？请联系系统管理员</span>,
  );
  function look(event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    root.current?.style.setProperty("--lean", `${Math.max(-5, Math.min(5, (event.clientX - bounds.left) / bounds.width * 10 - 5))}deg`);
    root.current?.style.setProperty("--look-x", `${Math.max(-4, Math.min(4, (event.clientX - bounds.left) / bounds.width * 8 - 4))}px`);
    root.current?.style.setProperty("--look-y", `${Math.max(-3, Math.min(3, (event.clientY - bounds.top) / bounds.height * 6 - 3))}px`);
  }
  return <main ref={root} className={next?"zx-login wn-login":"zx-login"} onPointerMove={look} data-privacy={eyesClosed} data-pending={submitting} data-typing={usernameFocused} data-revealed={revealed}>
    {!next && <section className="zx-login-story" aria-label="织序，让每一份协作井然有序">
      <a className="zx-login-brand" href="/login" aria-label="织序登录首页"><span className="zx-login-mark" aria-hidden="true">织</span><strong>织序<span>ZHIXU</span></strong></a>
      <div className="zx-login-scene" aria-hidden="true">
        <div className="zx-login-friend zx-login-friend-tall"><div className="zx-login-face"><span className="zx-login-eye" /><span className="zx-login-eye" /></div></div>
        <div className="zx-login-friend zx-login-friend-dark"><div className="zx-login-face"><span className="zx-login-eye" /><span className="zx-login-eye" /></div></div>
        <div className="zx-login-friend zx-login-friend-round"><div className="zx-login-face"><span className="zx-login-eye" /><span className="zx-login-eye" /></div></div>
        <div className="zx-login-friend zx-login-friend-small"><div className="zx-login-face"><span className="zx-login-eye" /><span className="zx-login-eye" /><i /></div></div>
        <span className="zx-login-scene-note">{eyesClosed ? "放心，我们不偷看。" : submitting ? "这就为你开门…" : usernameFocused ? "这位伙伴，我们认识！" : "准备好了，今天也一起出发。"}</span>
      </div>
      <p className="zx-login-story-footer">一针一线，各有其序。<span>EST. ZHIXU</span></p>
    </section>}
    <section className="zx-login-panel" aria-labelledby="login-heading">
      <div className="zx-login-form-wrap">
        {next?<><NextBrand /><h2 id="login-heading">{junto ? "登录 Next 工作台" : "登录本地工作台"}</h2></>:<><div className="zx-login-mobile-brand"><span className="zx-login-mark" aria-hidden="true">织</span><strong>织序 ZHIXU</strong></div>
        <h2 id="login-heading">登录到织序工作台</h2><p className="zx-login-intro">欢迎回来，让每一份协作井然有序。</p></>}
        {localMode ? <div className="zx-login-state"><p>当前版本使用本地工作台身份，无需在此输入密码。</p><a href="/quote-center">进入工作台 →</a></div>
          : session.status === "checking" || session.status === "authenticated" ? <p className="zx-login-state" role="status">{session.status === "checking" ? "正在确认登录状态…" : "登录成功，正在进入工作台…"}</p>
          : session.status === "error" ? <div className="zx-login-state" role="alert"><p>暂时无法确认登录状态，请检查网络后重试。</p><button className="zx-login-submit" type="button" onClick={() => void session.refresh()}>重新连接</button></div>
          : form}
        <p className="zx-login-note"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true"><rect x="4" y="8" width="12" height="9" rx="2" /><path d="M6 8V6a4 4 0 0 1 8 0v2" /></svg>你的工作空间，安心有序。</p>
      </div>
      <footer className="zx-login-footer"><span>织序 · 让协作井然有序</span><span>用心做好每一步</span></footer>
    </section>
  </main>;
}
