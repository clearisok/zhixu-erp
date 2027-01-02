import { PERMISSION_KEYS, type PermissionKey } from "../permissions/model/permissions";
import { createAuthRequests, AuthRequestError, type ServerSessionUser } from "./auth-http";

export type { ServerSessionUser };

export type ServerAuthentication = {
  user: ServerSessionUser;
  permissions: PermissionKey[];
};

export type ServerAuthClient = {
  login(username: string, password: string, rememberMe?: boolean): Promise<ServerAuthentication>;
  logout(): Promise<void>;
  getMe(): Promise<ServerSessionUser>;
  getPermissions(): Promise<PermissionKey[]>;
};

function safeMessage(status: number, code: string): string {
  if (code === "invalid_credentials") return "Server 账号或密码不正确。";
  if (code === "login_rate_limited" || status === 429) return "登录尝试过于频繁，请稍后再试。";
  if (code === "authentication_required" || status === 401) return "请登录织序 Server。";
  if (code === "permission_denied" || status === 403) return "当前 Server 账号没有执行此操作的权限。";
  if (code === "database_unavailable" || status === 503) return "织序 Server 暂时不可用，请稍后再试。";
  return "织序 Server 请求失败，请稍后再试。";
}

export class ServerAuthError extends AuthRequestError {
  constructor(
    status: number,
    code: string,
    message = safeMessage(status, code),
  ) {
    super(status, code, message);
    this.name = "ServerAuthError";
  }
}

const permissionKeys = new Set<string>(PERMISSION_KEYS);

function readPermissions(value: unknown): PermissionKey[] {
  if (!Array.isArray(value) || value.some((permission) => typeof permission !== "string")) {
    throw new ServerAuthError(500, "internal_error");
  }
  return [...new Set(value.filter((permission): permission is PermissionKey => permissionKeys.has(permission)))];
}

export function createServerAuthClient(options: {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
} = {}): ServerAuthClient {
  const { request, login, getMe } = createAuthRequests(options, ServerAuthError);
  return {
    async login(username, password, rememberMe = false) {
      const payload = await login(username, password, rememberMe);
      return { user: payload.user, permissions: readPermissions(payload.permissions) };
    },
    async logout() {
      await request("/api/v1/auth/logout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Zhixu-Request": "1",
        },
        body: "{}",
      });
    },
    getMe,
    async getPermissions() {
      const payload = await request("/api/v1/auth/permissions");
      return readPermissions(payload.permissions);
    },
  };
}

export const serverAuthClient = createServerAuthClient();
