"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AuthRequestError } from "../auth-http";

function loginError(error: unknown): string {
  if (error instanceof AuthRequestError) {
    if (error.code === "invalid_credentials" || error.status === 401) return "用户名或密码不正确，请重新输入。";
    if (error.status === 429) return "登录尝试有些频繁，请稍后再试。";
    if (error.status === 503) return "系统暂时无法连接，请稍后重试。";
  }
  return "暂时无法完成登录，请检查网络后重试。";
}
function EyeIcon({ open }: { open: boolean }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="2.5" />{!open && <path d="m3 3 18 18" />}</svg>;
}

export function useLoginForm(
  login: (username: string, password: string, rememberMe: boolean) => Promise<void>,
  enabled: boolean,
  loginLabel: string,
  helper?: ReactNode,
) {
  const errorElement = useRef<HTMLParagraphElement>(null), pending = useRef(false);
  const [username, setUsername] = useState(""), [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false), [passwordFocused, setPasswordFocused] = useState(false);
  const [usernameFocused, setUsernameFocused] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [submitting, setSubmitting] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (error) errorElement.current?.focus(); }, [error]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !enabled) return;
    const normalized = username.normalize("NFKC").trim();
    if (!normalized) { setError("请输入用户名。"); return; }
    pending.current = true; setSubmitting(true); setError("");
    try { await login(normalized, password, rememberMe); }
    catch (failure) { setError(loginError(failure)); }
    finally { setPassword(""); setShowPassword(false); pending.current = false; setSubmitting(false); }
  }
  const eyesClosed = passwordFocused || (showPassword && password.length > 0);
  const form = <form className="zx-login-form" onSubmit={submit} aria-busy={submitting}>
    <label htmlFor="login-username">用户名</label><input id="login-username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="输入你的用户名" value={username} onChange={event => setUsername(event.target.value)} onFocus={() => setUsernameFocused(true)} onBlur={() => setUsernameFocused(false)} required disabled={submitting} />
    <label htmlFor="login-password">密码</label><div className="zx-login-password"><input id="login-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="输入你的密码" value={password} onChange={event => setPassword(event.target.value)} onFocus={() => setPasswordFocused(true)} onBlur={() => setPasswordFocused(false)} required disabled={submitting} /><button type="button" className="zx-login-reveal" aria-label={showPassword ? "隐藏密码" : "显示密码"} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)} disabled={submitting}><EyeIcon open={showPassword} /></button></div>
    <div className="zx-login-options">
      <label className="zx-login-remember" htmlFor="login-remember"><input id="login-remember" name="rememberMe" type="checkbox" checked={rememberMe} onChange={event => setRememberMe(event.target.checked)} disabled={submitting} />保持登录 5 天</label>
      {helper}
    </div>
    {error && <p className="zx-login-error" ref={errorElement} role="alert" tabIndex={-1}>{error}</p>}
    <button className="zx-login-submit" aria-label={submitting ? "正在登录" : loginLabel} type="submit" disabled={submitting}><span>{submitting ? "正在登录…" : loginLabel}</span><span aria-hidden="true">{submitting ? "· · ·" : "→"}</span></button>
  </form>;
  return { form, eyesClosed, submitting, usernameFocused, revealed: showPassword && password.length > 0 };
}
