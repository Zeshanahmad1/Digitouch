// artifacts/api-server/src/lib/meeting-ai-llm.ts
/**
 * Optional LLM layer for translation, quick answers, summary polishing and assistant chat.
 * Powered primarily by Google GenAI (Gemini 4 Hydrogen / Carbon) with graceful fallback to Anthropic if configured.
 * Every call has a hard timeout and handles failures gracefully without throwing.
 */
import {
  classifyGeminiError,
  DEEP_GEMINI_MODEL,
  DEFAULT_GEMINI_MODEL,
  getGeminiClient,
  isGeminiConfigured,
  type ClassifiedGeminiError,
} from "./gemini";
import { logger } from "./logger";
import { makeSseParser } from "./sse-parse";
import { parseGeminiGrounding, parseGeminiSearchQueries, type WebSource } from "./web-search-core";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5";

export function llmEnabled(): boolean {
  return Boolean(isGeminiConfigured() || process.env.ANTHROPIC_API_KEY?.trim());
}

export function meetingAiModel(): string {
  if (isGeminiConfigured()) return DEFAULT_GEMINI_MODEL;
  return process.env.MEETING_AI_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL;
}

async function complete(args: {
  system: string;
  prompt: string;
  maxTokens: number;
  timeoutMs: number;
  responseMimeType?: string;
  model?: string;
  anthropicOnly?: boolean;
}): Promise<string | null> {
  if (!args.anthropicOnly && isGeminiConfigured()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), args.timeoutMs);
    try {
      const client = getGeminiClient();
      const response = await client.models.generateContent({
        model: args.model || DEFAULT_GEMINI_MODEL,
        contents: args.prompt,
        config: {
          systemInstruction: args.system,
          maxOutputTokens: args.maxTokens,
          abortSignal: controller.signal,
          ...(args.responseMimeType ? { responseMimeType: args.responseMimeType } : {}),
        },
      });
      const text = response.text?.trim() || null;
      if (text) return text;
    } catch (err) {
      const classified = classifyGeminiError(err);
      logger.warn(
        { code: classified.code, status: classified.status, model: args.model || DEFAULT_GEMINI_MODEL },
        "Gemini AI LLM request failed",
      );
    } finally {
      clearTimeout(timer);
    }
  }

  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs);
  try {
    const response = await fetch(ANTHROPIC_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.MEETING_AI_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL,
        max_tokens: args.maxTokens,
        system: args.system,
        messages: [{ role: "user", content: args.prompt }],
      }),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, "Anthropic LLM request rejected");
      return null;
    }
    const data = (await response.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = (data.content ?? [])
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("")
      .trim();
    return text || null;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Anthropic LLM request failed");
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Natural English translation of one utterance. Null => caller keeps original. */
export function translateToEnglish(text: string, lang: string): Promise<string | null> {
  return complete({
    system:
      "You translate live meeting speech into natural, fluent English. Output ONLY the translation, no notes, no quotes. Keep names, numbers and technical terms intact.",
    prompt: `Source language: ${lang}\n\n${text}`,
    maxTokens: 400,
    timeoutMs: 8000,
  });
}

/** Contextual quick answer grounded in the meeting transcript. */
export function answerFromTranscript(question: string, transcript: string): Promise<string | null> {
  return complete({
    system:
      "You are a live meeting copilot. Answer the participant's question in at most 2 short sentences, using ONLY the meeting transcript provided. If the transcript does not contain the answer, say so plainly and do not guess.",
    prompt: `Transcript (most recent last):\n${transcript}\n\nQuestion: ${question}`,
    maxTokens: 250,
    timeoutMs: 9000,
  });
}

/** Polishes the three summary nodes. Returns parsed JSON or null. */
export async function polishSummary(transcript: string): Promise<{
  keyPoints: string;
  bullets: string;
} | null> {
  const raw = await complete({
    system:
      'You write meeting notes. Respond with ONLY a JSON object: {"keyPoints": "<markdown bullet list of high-level executive takeaways>", "bullets": "<markdown numbered list of concrete next steps in the order discussed, with owner if stated>"}. Use only facts in the transcript.',
    prompt: transcript.slice(-12000),
    maxTokens: 1000,
    timeoutMs: 20000,
    responseMimeType: "application/json",
  });
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw.replace(/^```(?:json)?|```$/gm, "").trim()) as Record<string, unknown>;
    if (typeof parsed.keyPoints === "string" && typeof parsed.bullets === "string") {
      return { keyPoints: parsed.keyPoints, bullets: parsed.bullets };
    }
  } catch {
    // fall through
  }
  return null;
}

/** General short answer for the in-app assistant. Null when no key is set or the call fails. */
export function askAssistantLLM(
  question: string,
  context: string,
  opts?: { anthropicOnly?: boolean },
): Promise<string | null> {
  return complete({
    system:
      "You are the Digi-Touch Intelligent NOC & Operations Assistant. Answer clearly and concisely in the user's language (English or Roman Urdu). Use concise markdown bullets and **bold** for metrics, ticket refs, or page names. Use only the provided context for facts about the user's internal data; never invent ticket numbers. For 'where is ...' or 'how do I jump to ...' questions, use the app page list and keyboard shortcuts from the context.",
    prompt: `Context:\n${context.slice(0, 6000)}\n\nQuestion: ${question.slice(0, 500)}`,
    maxTokens: 700,
    timeoutMs: 15000,
    anthropicOnly: opts?.anthropicOnly,
  });
}

export type AssistantGeminiReply = {
  text: string;
  model: string;
  engine: "gemini" | "gemini-search";
  sources: WebSource[];
  searchQueries: string[];
};

export type AssistantGeminiResult =
  | { ok: true; reply: AssistantGeminiReply }
  | { ok: false; error: ClassifiedGeminiError };

/**
 * Rich multi-turn Gemini assistant call supporting deep reasoning (with automatic fallback
 * from paid deep model to gemini-4-hydrogen if a free-tier key is used) and live Google Search Grounding.
 * Returns structured error details instead of masking invalid-key failures.
 */
export async function askAssistantWithGeminiDetailed(args: {
  question: string;
  context: string;
  history?: Array<{ from: "me" | "bot"; text: string }>;
  useWebSearch?: boolean;
  deep?: boolean;
  timeoutMs?: number;
}): Promise<AssistantGeminiResult | null> {
  if (!isGeminiConfigured()) return null;

  const primaryModel = args.deep && !args.useWebSearch ? DEEP_GEMINI_MODEL : DEFAULT_GEMINI_MODEL;

  const systemInstruction = [
    "You are the Digi-Touch Operations AI Assistant inside a telecom NOC, messaging assurance, carrier routing, finance, HR, and ticketing command center.",
    "Reply in the same language the user uses (English or Roman Urdu).",
    "Format answers cleanly with concise markdown (**bold**, bullet points, or short numbered steps) so engineers can scan them fast.",
    "Use the provided live workspace context strictly for internal tickets, tasks, alarms, and app navigation. Never invent internal ticket refs or customer records.",
    args.useWebSearch
      ? "Google Search grounding is ACTIVE: use live web search to verify external telecom standards, SMPP/SIP/BGP diagnostics, vendor docs, carrier rules, or current facts, and summarize clearly."
      : "If asked where a screen is, cite the exact page name and keyboard shortcut from the context.",
  ].join(" ");

  const turns = (args.history ?? []).slice(-6).map((h) => ({
    role: h.from === "me" ? ("user" as const) : ("model" as const),
    parts: [{ text: h.text.slice(0, 500) }],
  }));

  const userTurn = {
    role: "user" as const,
    parts: [
      {
        text: `Live Workspace Context:\n${args.context.slice(0, 6000)}\n\nUser Message:\n${args.question.slice(0, 600)}`,
      },
    ],
  };

  const runModel = async (model: string): Promise<AssistantGeminiResult> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? 25_000);
    try {
      const client = getGeminiClient();
      const response = await client.models.generateContent({
        model,
        contents: [...turns, userTurn],
        config: {
          systemInstruction,
          maxOutputTokens: args.deep ? 1400 : 900,
          abortSignal: controller.signal,
          ...(args.useWebSearch ? { tools: [{ googleSearch: {} }] } : {}),
        },
      });
      const text = (response.text ?? "").trim();
      if (!text) {
        return {
          ok: false,
          error: {
            code: "UNKNOWN",
            status: 502,
            userMessage: "The Gemini service returned an empty response.",
            rawMessage: "Empty Gemini text response",
          },
        };
      }
      const candidate = response.candidates?.[0];
      const sources = args.useWebSearch ? parseGeminiGrounding(candidate) : [];
      const searchQueries = args.useWebSearch ? parseGeminiSearchQueries(candidate) : [];
      return {
        ok: true,
        reply: {
          text,
          model,
          engine: args.useWebSearch ? "gemini-search" : "gemini",
          sources,
          searchQueries,
        },
      };
    } catch (err) {
      return { ok: false, error: classifyGeminiError(err) };
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await runModel(primaryModel);
  if (
    !res.ok &&
    primaryModel !== DEFAULT_GEMINI_MODEL &&
    (res.error.code === "NOT_FOUND" ||
      res.error.code === "PERMISSION_DENIED" ||
      res.error.code === "RESOURCE_EXHAUSTED")
  ) {
    logger.warn(
      { code: res.error.code, fromModel: primaryModel, toModel: DEFAULT_GEMINI_MODEL },
      "Paid deep Gemini model unavailable for key; falling back to default model",
    );
    res = await runModel(DEFAULT_GEMINI_MODEL);
  }

  if (!res.ok) {
    logger.warn(
      { code: res.error.code, status: res.error.status, model: primaryModel },
      "askAssistantWithGemini failed",
    );
  }
  return res;
}

export async function askAssistantWithGemini(args: {
  question: string;
  context: string;
  history?: Array<{ from: "me" | "bot"; text: string }>;
  useWebSearch?: boolean;
  deep?: boolean;
  timeoutMs?: number;
}): Promise<AssistantGeminiReply | null> {
  const res = await askAssistantWithGeminiDetailed(args);
  return res && res.ok ? res.reply : null;
}

/**
 * Streams a completion token by token using Gemini SDK generateContentStream
 * (with fallback to Anthropic server-sent events if configured).
 * Resolves true when the stream finished normally, false on any failure (nothing is thrown).
 */
export async function streamComplete(
  args: { system: string; prompt: string; maxTokens: number; timeoutMs?: number },
  onDelta: (text: string) => void,
): Promise<boolean> {
  if (isGeminiConfigured()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? 90_000);
    try {
      const client = getGeminiClient();
      const responseStream = await client.models.generateContentStream({
        model: DEFAULT_GEMINI_MODEL,
        contents: args.prompt,
        config: {
          systemInstruction: args.system,
          maxOutputTokens: args.maxTokens,
          abortSignal: controller.signal,
        },
      });
      let emitted = false;
      for await (const chunk of responseStream) {
        if (chunk.text) {
          onDelta(chunk.text);
          emitted = true;
        }
      }
      return emitted;
    } catch (err) {
      const classified = classifyGeminiError(err);
      logger.warn({ code: classified.code, status: classified.status }, "Gemini AI stream failed");
    } finally {
      clearTimeout(timer);
    }
  }

  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? 90_000);
  try {
    const response = await fetch(ANTHROPIC_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: process.env.MEETING_AI_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL,
        max_tokens: args.maxTokens,
        stream: true,
        system: args.system,
        messages: [{ role: "user", content: args.prompt }],
      }),
    });
    if (!response.ok || !response.body) {
      logger.warn({ status: response.status }, "Anthropic stream rejected");
      return false;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const feed = makeSseParser((json) => {
      const evt = json as { type?: string; delta?: { type?: string; text?: string } };
      if (evt.type === "content_block_delta" && evt.delta?.type === "text_delta" && evt.delta.text) {
        onDelta(evt.delta.text);
      }
    });
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      feed(decoder.decode(value, { stream: true }));
    }
    return true;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Anthropic stream failed");
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export const ASK_SYSTEM =
  "You are a sharp meeting copilot. Answer the question using the meeting transcript. Be direct and useful: lead with the answer, then short bullets if it helps. Use plain markdown (- bullets, **bold**). If the transcript does not contain the answer, say so plainly and suggest what to ask. Do not invent facts. Reply in the language the question was asked in (English or Roman Urdu).";
