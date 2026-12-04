// artifacts/api-server/src/routes/ai.ts
import { Router, type IRouter, type Request, type Response } from "express";
import type { Stored } from "./operation";
import { classifyGeminiError, DEFAULT_GEMINI_MODEL, getGeminiClient, isGeminiConfigured } from "../lib/gemini";
import { logger } from "../lib/logger";
import { parseGeminiGrounding, parseGeminiSearchQueries } from "../lib/web-search-core";

const router: IRouter = Router();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;

const ALLOWED_MODELS = new Set([
  "gemini-4-carbon",
  "gemini-4-neon",
  "gemini-4-hydrogen",
  "gemini-3.1-flash-lite",
  "gemini-3.5-transcribe",
]);

/**
 * Multi-turn Gemini chatbot endpoint.
 * Maintains conversation history, supports role system instructions, and models:
 * - gemini-4-carbon for deep reasoning tasks
 * - gemini-4-neon for particularly complex interactive tasks
 * - gemini-4-hydrogen for general tasks (default)
 * - gemini-3.1-flash-lite for tasks that should happen fast
 */
router.post("/ai/chat", async (req: Request, res: Response) => {
  if (!memberOf(req)) {
    res.status(401).json({ error: "Sign in required." });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({ error: "GEMINI_API_KEY is not configured on the server." });
    return;
  }
  try {
    const { messages = [], systemInstruction, model = DEFAULT_GEMINI_MODEL } = req.body ?? {};
    const targetModel = ALLOWED_MODELS.has(model) ? model : DEFAULT_GEMINI_MODEL;

    const formattedContents = (Array.isArray(messages) ? messages : []).map((m: { role?: string; content?: string; text?: string }) => ({
      role: m.role === "assistant" || m.role === "model" ? "model" : "user",
      parts: [{ text: String(m.content || m.text || "") }],
    }));

    if (formattedContents.length === 0) {
      res.status(400).json({ error: "Conversation messages are required." });
      return;
    }

    const defaultSystemInstruction =
      "You are the Digi-Touch Intelligent NOC & Telecom Operations Assistant. " +
      "You assist engineers, managers, and executives with network monitoring, BGP/SIP/SMPP routing, " +
      "SLA compliance, ticket analysis, shift handovers, and system diagnostics. " +
      "Be concise, technical, precise, and proactive.";

    const client = getGeminiClient();
    const response = await client.models.generateContent({
      model: targetModel,
      contents: formattedContents,
      config: {
        systemInstruction: systemInstruction || defaultSystemInstruction,
      },
    });

    res.json({
      text: response.text ?? "",
      model: targetModel,
    });
  } catch (err) {
    const classified = classifyGeminiError(err);
    logger.warn({ code: classified.code, status: classified.status }, "AI chat failed");
    res.status(classified.status).json({ error: classified.userMessage, code: classified.code });
  }
});

/**
 * Audio transcription endpoint using gemini-3.5-transcribe.
 * Accepts microphone audio input (base64) and returns verbatim transcription.
 */
router.post("/ai/transcribe", async (req: Request, res: Response) => {
  if (!memberOf(req)) {
    res.status(401).json({ error: "Sign in required." });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({ error: "GEMINI_API_KEY is not configured on the server." });
    return;
  }
  try {
    const { audioBase64, mimeType = "audio/webm" } = req.body ?? {};

    if (!audioBase64 || typeof audioBase64 !== "string") {
      res.status(400).json({ error: "Audio base64 data is required." });
      return;
    }

    const cleanBase64 = audioBase64.includes(",") ? audioBase64.split(",")[1] : audioBase64;

    const audioPart = {
      inlineData: {
        mimeType: mimeType || "audio/webm",
        data: cleanBase64,
      },
    };

    const client = getGeminiClient();
    const response = await client.models.generateContent({
      model: "gemini-3.5-transcribe",
      contents: {
        parts: [
          audioPart,
          { text: "Transcribe this audio recording accurately and verbatim. Return only the transcription text." },
        ],
      },
    });

    res.json({
      text: response.text?.trim() ?? "",
    });
  } catch (err) {
    const classified = classifyGeminiError(err);
    logger.warn({ code: classified.code, status: classified.status }, "Audio transcription failed");
    res.status(classified.status).json({ error: classified.userMessage, code: classified.code });
  }
});

/**
 * Google Search Grounding endpoint using gemini-4-hydrogen with { googleSearch: {} }.
 * Provides real-time up-to-date telecom, vendor, network carrier, and technical data.
 */
router.post("/ai/search-grounding", async (req: Request, res: Response) => {
  if (!memberOf(req)) {
    res.status(401).json({ error: "Sign in required." });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({ error: "GEMINI_API_KEY is not configured on the server." });
    return;
  }
  try {
    const { query, context = "" } = req.body ?? {};

    if (!query || typeof query !== "string") {
      res.status(400).json({ error: "Search query is required." });
      return;
    }

    const prompt = context
      ? `Context: ${context}\n\nUser Question: ${query}`
      : query;

    const client = getGeminiClient();
    const response = await client.models.generateContent({
      model: DEFAULT_GEMINI_MODEL,
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        systemInstruction:
          "You are Digi-Touch Telecom Intelligence. Provide grounded, up-to-date, factual information " +
          "using Google Search data. Always cite sources, carriers, and references where applicable.",
      },
    });

    const candidate = response.candidates?.[0];
    const sources = parseGeminiGrounding(candidate);
    const searchQueries = parseGeminiSearchQueries(candidate);

    res.json({
      text: response.text ?? "",
      sources,
      searchQueries,
      model: DEFAULT_GEMINI_MODEL,
    });
  } catch (err) {
    const classified = classifyGeminiError(err);
    logger.warn({ code: classified.code, status: classified.status }, "Search grounding failed");
    res.status(classified.status).json({ error: classified.userMessage, code: classified.code });
  }
});

/**
 * Structured incident & chat summarization endpoint.
 */
router.post("/ai/summarize-incident", async (req: Request, res: Response) => {
  if (!memberOf(req)) {
    res.status(401).json({ error: "Sign in required." });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({ error: "GEMINI_API_KEY is not configured on the server." });
    return;
  }
  try {
    const { transcript, title = "NOC Incident" } = req.body ?? {};

    if (!transcript) {
      res.status(400).json({ error: "Transcript is required." });
      return;
    }

    const client = getGeminiClient();
    const response = await client.models.generateContent({
      model: DEFAULT_GEMINI_MODEL,
      contents: `Summarize the following incident conversation into an executive briefing:\n\nTitle: ${title}\n\nTranscript:\n${transcript}`,
      config: {
        systemInstruction:
          "Generate a structured incident briefing with: 1) Executive Summary, 2) Root Cause / Observed Impact, " +
          "3) Actions Taken, 4) Current Status & Next Steps, and 5) SLA / Customer Impact.",
      },
    });

    res.json({
      summary: response.text ?? "",
    });
  } catch (err) {
    const classified = classifyGeminiError(err);
    logger.warn({ code: classified.code, status: classified.status }, "Incident summarization failed");
    res.status(classified.status).json({ error: classified.userMessage, code: classified.code });
  }
});

export default router;
