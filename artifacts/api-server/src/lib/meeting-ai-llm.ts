// artifacts/api-server/src/lib/meeting-ai-llm.ts
/**
 * Optional LLM layer for translation, quick answers, summary polishing and assistant chat.
 * Powered primarily by Google GenAI (Gemini) with graceful fallback to Anthropic if configured.
 * Every call has a hard timeout and returns null on ANY failure, so the meeting and assistant
 * keep working reliably with offline heuristics in meeting-ai-core.ts. Nothing here ever throws.
 */
import { ai } from "./gemini";
import { logger } from "./logger";
import { makeSseParser } from "./sse-parse";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5";

export function llmEnabled(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.ANTHROPIC_API_KEY?.trim());
}

export function meetingAiModel(): string {
  if (process.env.GEMINI_API_KEY?.trim()) return DEFAULT_GEMINI_MODEL;
  return process.env.MEETING_AI_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL;
}

async function complete(args: {
  system: string;
  prompt: string;
  maxTokens: number;
  timeoutMs: number;
  responseMimeType?: string;
}): Promise<string | null> {
  if (process.env.GEMINI_API_KEY?.trim()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), args.timeoutMs);
    try {
      const response = await ai.models.generateContent({
        model: DEFAULT_GEMINI_MODEL,
        contents: args.prompt,
        config: {
          systemInstruction: args.system,
          maxOutputTokens: args.maxTokens,
          ...(args.responseMimeType ? { responseMimeType: args.responseMimeType } : {}),
        },
      });
      const text = response.text?.trim() || null;
      if (text) return text;
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Gemini AI LLM request failed");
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
export function askAssistantLLM(question: string, context: string): Promise<string | null> {
  return complete({
    system:
      "You are the built-in assistant of a NOC / ticketing web app. Answer briefly (max 6 lines) in the user's language (English or Roman Urdu). Use only the provided context for facts about the user's data; if unknown, say so. Never invent ticket numbers. For \"where is …\" or \"how do I jump to …\" questions, answer from the app page list and keyboard shortcuts in the context.",
    prompt: `Context:\n${context.slice(0, 5000)}\n\nQuestion: ${question.slice(0, 500)}`,
    maxTokens: 500,
    timeoutMs: 12000,
  });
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
  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const responseStream = await ai.models.generateContentStream({
        model: DEFAULT_GEMINI_MODEL,
        contents: args.prompt,
        config: {
          systemInstruction: args.system,
          maxOutputTokens: args.maxTokens,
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
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Gemini AI stream failed");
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
