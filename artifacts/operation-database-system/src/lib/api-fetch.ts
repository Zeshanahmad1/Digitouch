export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function resolveApiBase(): string {
  const configured = String(import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/$/, "");
  if (!configured) return "/api";
  if (configured.startsWith("/")) return configured;
  try {
    const parsed = new URL(configured);
    if (parsed.hostname.toLowerCase() === "your-api.example.com") {
      return "/api";
    }
    return configured;
  } catch {
    return "/api";
  }
}

const API_BASE = resolveApiBase();

function buildUrl(path: string) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  if (API_BASE === "/api") return `${API_BASE}${normalizedPath}`;
  return `${API_BASE}${normalizedPath}`;
}

/** Full URL for a path under the API base (used by streaming requests that cannot go through apiFetch). */
export const apiUrl = (path: string) => buildUrl(path);

/** Random id kept in this browser. Sent with every request so the Cloud Administrator can see and block a device. */
export function deviceId(): string {
  try {
    let id = window.localStorage.getItem("ops-device-id") || "";
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) {
      id = (crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`).slice(0, 64);
      window.localStorage.setItem("ops-device-id", id);
    }
    return id;
  } catch {
    return "";
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const url = buildUrl(path);
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  const did = deviceId();
  if (did) headers.set("X-Device-Id", did);
  try {
    const uid = window.localStorage.getItem("dt_local_uid");
    if (uid && uid !== "signed_out") {
      if (!headers.has("X-Local-User")) headers.set("X-Local-User", uid);
      const rawAccs = window.localStorage.getItem("dt_local_accounts_v1");
      if (rawAccs && !headers.has("X-Local-Profile")) {
        const list = JSON.parse(rawAccs) as Array<{ id?: string; name?: string; email?: string }>;
        const match = Array.isArray(list) ? list.find((a) => a.id === uid) : undefined;
        if (match?.email) headers.set("X-Local-Profile", encodeURIComponent(JSON.stringify(match)));
      }
    }
  } catch {
    /* ignore */
  }
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      credentials: "include",
      headers,
    });
  } catch (error) {
    throw new ApiError(
      0,
      error instanceof Error
        ? `Network request failed: ${error.message}`
        : "Network request failed.",
    );
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let data: unknown;

  if (text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
  }

  if (!response.ok) {
    let message = `Request failed with status ${response.status}.`;

    if (data && typeof data === "object") {
      const body = data as {
        error?: unknown;
        message?: unknown;
        errors?: unknown;
        testResult?: { message?: unknown };
      };
      // Per-field validation errors (e.g. inline edits) are more useful than
      // the generic "Nothing was saved".
      const fieldErrors =
        body.errors && typeof body.errors === "object"
          ? Object.values(body.errors as Record<string, unknown>).map(String).filter(Boolean)
          : [];
      if (fieldErrors.length) message = fieldErrors.join(" ");
      else if (body.testResult?.message) message = String(body.testResult.message);
      else if (body.error) message = String(body.error);
      else if (body.message) message = String(body.message);
    }

    if (
      message === `Request failed with status ${response.status}.` &&
      text.trim() &&
      text.trim().length <= 500 &&
      !/^<!doctype html|^<html[\s>]/i.test(text.trim())
    ) {
      message = text.trim();
    }

    if (
      message === `Request failed with status ${response.status}.` &&
      response.statusText
    ) {
      message = response.statusText;
    }

    if (/^<!doctype html|^<html[\s>]/i.test(text.trim())) {
      message = `${message} — API returned an HTML page instead of JSON. Check that the API server is running and the /api proxy is configured.`;
    }

    if (response.status === 403 && (data as { accessBlocked?: unknown } | undefined)?.accessBlocked) {
      window.dispatchEvent(new Event("ops-access-blocked"));
    }
    throw new ApiError(response.status, message);
  }

  if (!text.trim()) return undefined as T;
  return data as T;
}
