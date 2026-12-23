"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertBanner,
  AppShell,
  Button,
  Checkbox,
  FormItem,
  FormSection,
  FormShell,
  Modal,
  PageContainer,
  PageHeader,
  ReadOnlyField,
  StatusTag,
} from "@/components/foundation";
import { useServerSession } from "@/features/server-auth";
import type {
  AccountView,
  Change,
} from "../../../server/personal-ainuoke/contract";
import "./personal-account.css";

const problems = {
  rejected: "艾诺科拒绝了登录。请确认账号、密码和访问权限。",
  unavailable: "未确认登录结果，请核对艾诺科的网络或服务状态。",
  interrupted: "上次连接中断，请核实后再恢复。",
  seats: "艾诺科可用席位不足。请等待席位释放。",
};
const labels = {
  empty: "未配置",
  paused: "已暂停",
  blocked: "连接暂停",
  enabled: "按需登录",
};
export function PersonalAccountPage() {
  const { user } = useServerSession();
  return (
    <AppShell title="艾诺科账号配置">
      <PageContainer>
        {user && <Account key={user.id} actor={user.id} name={user.name} />}
      </PageContainer>
    </AppShell>
  );
}

function Account({ actor, name }: { actor: string; name: string }) {
  const [view, setView] = useState<AccountView | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [forget, setForget] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const password = useRef<HTMLInputElement>(null);
  const username = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const load = useCallback(
    async (command?: Change) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setNotice("");
      setError("");
      const fallback = "暂时无法确认账号状态，请刷新后再试。";
      try {
        const response = await fetch("/api/v1/me/ainuoke-account", {
          method: command ? "POST" : "GET",
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          headers: {
            "X-Zhixu-Current-User": actor,
            ...(command
              ? { "Content-Type": "application/json", "X-Zhixu-Request": "1" }
              : {}),
          },
          body: command ? JSON.stringify(command) : undefined,
        });
        const data = await response.json();
        if (!response.ok) {
          if ([401, 403, 409].includes(response.status)) {
            setView(null);
            setEditing(false);
          }
          setError(data?.error?.message || fallback);
          return;
        }
        const next = data as AccountView;
        setView(next);
        if (command && !next.problem) {
          setEditing(false);
          setNotice(
            {
              save: "已验证并加密保存，自动登录已启用。",
              pause: "自动登录已暂停。",
              resume: "已恢复自动登录。",
              connect: "个人会话已就绪。",
              forget: "已解除绑定并移除保存的凭据。",
            }[command.action],
          );
        }
      } catch {
        setError(fallback);
      } finally {
        inFlight.current = false;
        setBusy(false);
        setForget(false);
      }
    },
    [actor],
  );
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return load();
    });
    return () => {
      active = false;
    };
  }, [load]);
  const bound = view && view.state !== "empty";
  const showForm = view && (!bound || editing);
  const command = (action: "pause" | "resume" | "connect" | "forget") => {
    if (view) void load({ action, revision: view.revision });
  };
  return (
    <div className="wo-personal-account">
      <PageHeader
        title="艾诺科账号配置"
        status={
          view ? (
            <StatusTag
              tone={
                view.problem
                  ? "warning"
                  : view.connected
                    ? "success"
                    : "neutral"
              }
            >
              {view.connected ? "会话已建立" : labels[view.state]}
            </StatusTag>
          ) : null
        }
        actions={
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void load()}
          >
            {busy ? "处理中…" : "刷新状态"}
          </Button>
        }
      />
      {error && <AlertBanner tone="danger" title={error} />}
      {notice && <div role="status">{notice}</div>}
      {view?.problem && (
        <AlertBanner tone="warning" title={problems[view.problem]}>
          {bound ? "原配置已保留，自动登录已暂停。" : "本次未保存账号。"}
        </AlertBanner>
      )}
      {view && (
        <FormSection title="我的连接" columns={2}>
          <ReadOnlyField label="织序用户" value={name} />
          <ReadOnlyField
            label="艾诺科账号"
            value={view.account ?? "尚未绑定"}
          />
          {bound && (
            <>
              <ReadOnlyField
                label="最近登录成功"
                value={
                  view.lastLoginAt
                    ? new Date(view.lastLoginAt).toLocaleString("zh-CN", {
                        hour12: false,
                      })
                    : "暂无记录"
                }
              />
              <ReadOnlyField
                label="自动登录"
                value={view.state === "enabled" ? "已启用" : "已暂停"}
              />
            </>
          )}
          {bound && !editing && (
            <div className="wo-personal-actions">
              {view.state === "enabled" ? (
                <>
                  {!view.connected && (
                    <Button disabled={busy} onClick={() => command("connect")}>
                      立即连接
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => command("pause")}
                  >
                    暂停自动登录
                  </Button>
                </>
              ) : (
                <Button disabled={busy} onClick={() => command("resume")}>
                  恢复并连接
                </Button>
              )}
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setEditing(true);
                  setNotice("");
                }}
              >
                更新账号或密码
              </Button>
              <Button
                variant="text"
                disabled={busy}
                onClick={() => setForget(true)}
              >
                解除绑定
              </Button>
            </div>
          )}
        </FormSection>
      )}
      {showForm && (
        <FormShell
          autoComplete="off"
          onSubmit={async () => {
            if (!username.current || !password.current || !view || busy) return;
            const secret = password.current.value;
            password.current.value = "";
            await load({
              action: "save",
              username: username.current.value,
              password: secret,
              revision: view.revision,
              consent: true,
            });
          }}
        >
          <FormSection title={bound ? "更新个人账号" : "绑定个人账号"}>
            <FormItem label="艾诺科登录名" required>
              {(field) => (
                <input
                  {...field}
                  className="qc-control"
                  ref={username}
                  maxLength={100}
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={busy}
                  placeholder="输入本人的艾诺科账号"
                />
              )}
            </FormItem>
            <FormItem label="艾诺科密码" required>
              {(field) => (
                <input
                  {...field}
                  className="qc-control"
                  ref={password}
                  type="password"
                  maxLength={256}
                  required
                  autoComplete="new-password"
                  disabled={busy}
                  placeholder="输入密码"
                />
              )}
            </FormItem>
            <div className="wo-personal-wide">
              <AlertBanner
                tone="warning"
                title="艾诺科登录接口使用 HTTP 明文传输"
              >
                保存会立即验证登录，可能占用一个艾诺科席位。不会强制顶掉其他登录。
              </AlertBanner>
            </div>
            <label className="wo-personal-consent">
              <Checkbox required disabled={busy} />
              <span>
                同意在 Junto
                加密保存本人的账号和密码，登录织序时自动连接艾诺科。
              </span>
            </label>
            <div className="wo-personal-actions">
              <Button type="submit" disabled={busy}>
                {busy ? "正在验证…" : "验证并保存"}
              </Button>
              {bound && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setEditing(false)}
                >
                  取消
                </Button>
              )}
            </div>
          </FormSection>
        </FormShell>
      )}
      <Modal
        open={forget}
        tone="danger"
        title="解除艾诺科账号绑定？"
        onClose={() => setForget(false)}
        closeDisabled={busy}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setForget(false)}
            >
              取消
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => command("forget")}
            >
              确认解除
            </Button>
          </>
        }
      >
        将删除你在织序保存的艾诺科账号和密码，清除个人会话并停止自动登录。后台物料采集不受影响。
      </Modal>
    </div>
  );
}
