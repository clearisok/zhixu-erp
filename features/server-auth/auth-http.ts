export type ServerSessionUser = {
  id: string;
  username: string;
  name: string;
};

const safeCodes = new Set([
  "invalid_credentials",
  "login_rate_limited",
  "authentication_required",
  "permission_denied",
  "database_unavailable",
  "internal_error",
]);

export class AuthRequestError extends Error {
  constructor(readonly status: number, readonly code: string, message = "登录请求失败") {
    super(message);
  }
}

function safeCode(status: number, code: unknown): string {
  if (typeof code === "string" && safeCodes.has(code)) return code;
  if (status === 401) return "authentication_required";
  if (status === 403) return "permission_denied";
  if (status === 429) return "login_rate_limited";
  if (status === 503) return "database_unavailable";
  return "internal_error";
}

async function responsePayload(response: Response): Promise<Record<string, unknown>> {
  try {
    const payload = await response.json() as unknown;
    return payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function readUser(value: unknown, Failure: typeof AuthRequestError): ServerSessionUser {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Failure(500, "internal_error");
  }
  const user = value as Record<string, unknown>;
  if (typeof user.id !== "string" || !user.id
    || typeof user.username !== "string" || !user.username
    || typeof user.name !== "string") {
    throw new Failure(500, "internal_error");
  }
  return { id: user.id, username: user.username, name: user.name };
}

async function parseResponse(response: Response, Failure: typeof AuthRequestError): Promise<Record<string, unknown>> {
  const payload = await responsePayload(response);
  if (!response.ok) {
    const error = payload.error && typeof payload.error === "object" && !Array.isArray(payload.error)
      ? payload.error as Record<string, unknown>
      : {};
    const code = safeCode(response.status, error.code);
    throw new Failure(response.status, code);
  }
  return payload;
}

export function createAuthRequests(options: {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
} = {}, Failure: typeof AuthRequestError = AuthRequestError) {
  const baseUrl = (options.baseUrl ?? "").replace(/\/$/u, "");
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        credentials: "include",
        cache: "no-store",
      });
    } catch {
      throw new Failure(0, "database_unavailable");
    }
    return parseResponse(response, Failure);
  }

  return {
    request,
    async login(username: string, password: string, rememberMe = false) {
      const payload = await request("/api/v1/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Zhixu-Request": "1",
        },
        body: JSON.stringify({ username, password, rememberMe }),
      });
      return { user: readUser(payload.user, Failure), permissions: payload.permissions };
    },
    async getMe() {
      const payload = await request("/api/v1/auth/me");
      return readUser(payload.user, Failure);
    },
  };
}
