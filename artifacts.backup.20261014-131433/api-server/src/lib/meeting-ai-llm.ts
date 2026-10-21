// artifacts/api-server/src/lib/meeting-ai-llm.ts
/**
 * Optional LLM layer for translation, quick answers and summary polishing.
 *
 * Enabled only when ANTHROPIC_API_KEY is set. Every call has a hard timeout and
 * returns null on ANY failure, so the meeting keeps working with the offline
 * heuristics in meeting-ai-core.ts. Nothing here ever throws.
 */
import { logger } from "./logger";

const API_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_MODEL = "claude-sonnet-5-5";

export function llmEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

async function complete(args: {
  system: string;
  prompt: string;
  maxTokens: number;
  timeoutMs: number;
}): Promise<string | null> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs);
  try {
    const response = await fetch(API_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.MEETING_AI_MODEL?.trim() || DEFAULT_MODEL,
        max_tokens: args.maxTokens,
        system: args.system,
        messages: [{ role: "user", content: args.prompt }],
      }),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, "Meeting AI LLM request rejected");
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
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Meeting AI LLM request failed");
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
    maxTokens: 220,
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
    maxTokens: 900,
    timeoutMs: 20000,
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
