// artifacts/api-server/src/lib/gemini.ts
import { GoogleGenAI } from "@google/genai";

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
export const DEEP_GEMINI_MODEL = "gemini-4-carbon";
export const FAST_GEMINI_MODEL = "gemini-3.1-flash-lite";

export type GeminiErrorCode =
  | "API_KEY_INVALID"
  | "PERMISSION_DENIED"
  | "RESOURCE_EXHAUSTED"
  | "NOT_FOUND"
  | "ABORTED"
  | "UNKNOWN";

export type ClassifiedGeminiError = {
  code: GeminiErrorCode;
  status: number;
  userMessage: string;
  rawMessage: string;
};

const PLACEHOLDER_KEY_RE =
  /^(?:your[_-]?(?:gemini|google)?[_-]?api[_-]?key|placeholder|replace[_-]?me|changeme|insert[_-]?.*key|<[^>]+>|x{4,}|undefined|null)$/i;

function normalizeKeyCandidate(raw: string | undefined): string {
  if (!raw) return "";
  const cleaned = raw.trim().replace(/^['"]+|['"]+$/g, "").trim();
  if (!cleaned || PLACEHOLDER_KEY_RE.test(cleaned)) return "";
  return cleaned;
}

/**
 * Resolves the active Gemini API key from environment variables cleanly,
 * stripping accidental quotes/whitespace and rejecting template placeholders.
 */
export function resolveGeminiApiKey(): string {
  return (
    normalizeKeyCandidate(process.env.GEMINI_API_KEY) ||
    normalizeKeyCandidate(process.env.GOOGLE_API_KEY)
  );
}

let cachedKey = "";
let cachedClient: GoogleGenAI | null = null;

export function isGeminiConfigured(): boolean {
  return Boolean(resolveGeminiApiKey());
}

/**
 * Returns a GoogleGenAI client bound to the active Gemini API key,
 * lazily re-initializing if the environment key changes at runtime.
 */
export function getGeminiClient(): GoogleGenAI {
  const key = resolveGeminiApiKey();
  if (!cachedClient || cachedKey !== key) {
    cachedKey = key;
    cachedClient = new GoogleGenAI({
      apiKey: key || undefined,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedClient;
}

export const ai = new GoogleGenAI({
  apiKey: resolveGeminiApiKey() || undefined,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

export function classifyGeminiError(err: unknown): ClassifiedGeminiError {
  const errObj = (err && typeof err === "object" ? err : {}) as {
    status?: number;
    statusCode?: number;
    name?: string;
    message?: string;
  };
  const rawMessage = err instanceof Error ? err.message : String(err ?? "Unknown Gemini error");
  const lower = rawMessage.toLowerCase();
  const explicitStatus = Number(errObj.status ?? errObj.statusCode ?? 0) || 0;

  if (errObj.name === "AbortError" || lower.includes("aborted") || lower.includes("timed out")) {
    return {
      code: "ABORTED",
      status: 504,
      userMessage: "The Gemini request timed out. Please try again.",
      rawMessage,
    };
  }

  if (
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("invalid api key") ||
    (lower.includes("invalid_argument") && lower.includes("api key"))
  ) {
    return {
      code: "API_KEY_INVALID",
      status: 400,
      userMessage:
        "The configured Gemini API key is invalid or unauthorized. Please check or select a valid API key in the Settings > Secrets panel.",
      rawMessage,
    };
  }

  if (
    lower.includes("permission_denied") ||
    explicitStatus === 401 ||
    explicitStatus === 403 ||
    lower.includes("permission denied") ||
    lower.includes("unauthorized")
  ) {
    return {
      code: "PERMISSION_DENIED",
      status: explicitStatus === 401 ? 401 : 403,
      userMessage:
        "Gemini API access was denied for the current key or model. Please verify your API key in the Settings > Secrets panel.",
      rawMessage,
    };
  }

  if (
    lower.includes("resource_exhausted") ||
    explicitStatus === 429 ||
    lower.includes("quota") ||
    lower.includes("rate limit")
  ) {
    return {
      code: "RESOURCE_EXHAUSTED",
      status: 429,
      userMessage:
        "Gemini API quota or rate limit was exceeded. Wait a moment or select a billing-enabled API key in the Settings > Secrets panel.",
      rawMessage,
    };
  }

  if (lower.includes("not_found") || explicitStatus === 404 || lower.includes("is not found for api version")) {
    return {
      code: "NOT_FOUND",
      status: 404,
      userMessage: "The requested Gemini model is unavailable for this API key.",
      rawMessage,
    };
  }

  return {
    code: "UNKNOWN",
    status: explicitStatus >= 400 && explicitStatus < 600 ? explicitStatus : 502,
    userMessage: "The Gemini AI service is temporarily unavailable.",
    rawMessage,
  };
}
