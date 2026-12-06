/** Same-origin JSON calls to the backend (Vercel rewrites /api/* to it). */
export interface ApiResponse {
  status: number;
  body: unknown;
  headers: Headers;
}

export interface Api {
  get(path: string): Promise<ApiResponse>;
  post(path: string, body: unknown, headers?: Record<string, string>): Promise<ApiResponse>;
}

async function call(path: string, init: RequestInit): Promise<ApiResponse> {
  const r = await fetch(path, { ...init, credentials: "same-origin" });
  let body: unknown = null;
  try {
    body = await r.json();
  } catch {
    body = { error: `HTTP ${r.status}` };
  }
  return { status: r.status, body, headers: r.headers };
}

export const fetchApi: Api = {
  get: (path) => call(path, { method: "GET" }),
  post: (path, body, headers = {}) => call(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }),
};

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
    this.name = "ApiError";
  }
}

export const errorCode = (body: unknown) => (body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : "unexpected-answer");

export function ok<T>(r: ApiResponse): T {
  if (r.status !== 200) throw new ApiError(r.status, errorCode(r.body));
  return r.body as T;
}

/** Base64 of UTF-8 JSON, as x402 headers carry it. */
export function base64Json(v: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(v));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
