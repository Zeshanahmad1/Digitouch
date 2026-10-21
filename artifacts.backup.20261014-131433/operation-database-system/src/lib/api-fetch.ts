export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const configuredBase = String(import.meta.env.VITE_API_BASE_URL ?? "").trim();
const API_BASE = configuredBase.replace(/\/$/, "") || "/api";

function buildUrl(path: string) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  if (API_BASE === "/api") return `${API_BASE}${normalizedPath}`;
  return `${API_BASE}${normalizedPath}`;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const url = buildUrl(path);
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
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

    throw new ApiError(response.status, message);
  }

  if (!text.trim()) return undefined as T;
  return data as T;
}
