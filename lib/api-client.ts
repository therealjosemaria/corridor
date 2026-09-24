// Keep browser requests same-origin. next.config.ts proxies /api to the
// authoritative Pi API in cloud deployments.
const apiBase = "";
const SESSION_STORAGE_KEY = "corridor_session_token";

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export async function corridorApi<T>(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (typeof window !== "undefined") {
    const sessionToken = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (sessionToken && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${sessionToken}`);
  }

  let response: Response;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers,
      credentials: "include",
      cache: "no-store",
      signal: init.signal ?? controller.signal,
    });
  } catch {
    throw new ApiError(503, "SERVICE_UNAVAILABLE");
  } finally {
    window.clearTimeout(timeout);
  }

  const body = (await response.json().catch(() => ({}))) as T & { error?: string; sessionToken?: unknown };
  if (!response.ok) throw new ApiError(response.status, body.error ?? "REQUEST_FAILED");
  if (typeof window !== "undefined" && typeof body.sessionToken === "string" && body.sessionToken) {
    window.localStorage.setItem(SESSION_STORAGE_KEY, body.sessionToken);
  }
  return body;
}
