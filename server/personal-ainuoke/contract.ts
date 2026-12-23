export const accountPath = "/api/v1/me/ainuoke-account";
export type Change =
  | {
      action: "save";
      revision: string;
      username: string;
      password: string;
      consent: true;
    }
  | { action: "pause" | "resume" | "connect" | "forget"; revision: string };
export type Command = Change | { action: "view" | "auto" };
export type AccountFailure =
  | "rejected"
  | "seats"
  | "unavailable"
  | "interrupted";
export type AccountView = {
  revision: string;
  account: string | null;
  state: "empty" | "paused" | "blocked" | "enabled";
  connected: boolean;
  lastLoginAt: string | null;
  problem: AccountFailure | null;
};
export type AccountResponse =
  | AccountView
  | { error: "conflict" | "busy" | "unavailable" | "limit" };
export type PersonalPort = (
  actor: string,
  command: Command,
) => Promise<AccountResponse>;
export const actorPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function parseChange(body: Record<string, unknown>): Change | null {
  const { action, revision, username, password } = body;
  if (typeof revision !== "string" || !/^[0-9a-f]{64}$/.test(revision))
    return null;
  if (
    action === "save" &&
    Object.keys(body).length === 5 &&
    body.consent === true &&
    typeof username === "string" &&
    username.trim() &&
    username.length <= 100 &&
    typeof password === "string" &&
    password.trim() &&
    password.length <= 256 &&
    !/[\u0000-\u001f\u007f]/u.test(username + password)
  ) {
    return {
      action,
      revision,
      username: username.trim(),
      password,
      consent: true,
    };
  }
  if (
    Object.keys(body).length === 2 &&
    (action === "pause" ||
      action === "resume" ||
      action === "forget" ||
      action === "connect")
  )
    return { action, revision };
  return null;
}
