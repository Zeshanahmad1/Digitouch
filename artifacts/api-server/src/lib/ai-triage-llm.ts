/**
 * AI call for automatic ticket triage.
 * Prefers server-side @google/genai (gemini-4-hydrogen) when GEMINI_API_KEY is set,
 * otherwise uses ANTHROPIC_API_KEY if set, and returns null cleanly on any failure
 * so built-in Support Brain handles local fallback.
 */
import { ai } from "./gemini";
import { logger } from "./logger";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5";
const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";

export const triageEnabled = (): boolean =>
  Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.ANTHROPIC_API_KEY?.trim());

export const triageModel = (): string => {
  if (process.env.GEMINI_API_KEY?.trim()) return DEFAULT_GEMINI_MODEL;
  return process.env.TRIAGE_AI_MODEL?.trim() || process.env.MEETING_AI_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL;
};

export async function triageLLM(system: string, prompt: string, timeoutMs = 10_000): Promise<string | null> {
  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const response = await ai.models.generateContent({
        model: DEFAULT_GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction: system,
          responseMimeType: "application/json",
        },
      });
      const text = (response.text ?? "").trim();
      if (text) return text;
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Gemini triage call failed");
    }
  }

  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(ANTHROPIC_URL, {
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
