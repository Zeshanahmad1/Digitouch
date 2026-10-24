/**
 * The AI call for ticket triage. Same rules as lib/meeting-ai-llm.ts: needs ANTHROPIC_API_KEY, hard timeout,
 * returns null on ANY failure (so a ticket is never held up by the AI), never throws.
 * Model: TRIAGE_AI_MODEL, else MEETING_AI_MODEL, else the default below.
 */
import { logger } from "./logger";

const API_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_MODEL = "claude-sonnet-5-5";

export const triageEnabled = (): boolean => Boolean(process.env.ANTHROPIC_API_KEY?.trim());
export const triageModel = (): string => process.env.TRIAGE_AI_MODEL?.trim() || process.env.MEETING_AI_MODEL?.trim() || DEFAULT_MODEL;

export async function triageLLM(system: string, prompt: string, timeoutMs = 10_000): Promise<string | null> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(API_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: triageModel(), max_tokens: 700, system, messages: [{ role: "user", content: prompt }] }),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, "AI triage request rejected");
      return null;
    }
    const data = (await response.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim();
    return text || null;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "AI triage request failed");
    return null;
  } finally {
    clearTimeout(timer);
  }
}
