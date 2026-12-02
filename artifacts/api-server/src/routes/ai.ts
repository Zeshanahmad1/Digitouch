// artifacts/api-server/src/routes/ai.ts
import { Router, type IRouter, type Request, type Response } from "express";
import { ai } from "../lib/gemini";
import { logger } from "../lib/logger";

const router: IRouter = Router();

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
  try {
    const { messages = [], systemInstruction, model = "gemini-4-hydrogen" } = req.body ?? {};

    const targetModel = ALLOWED_MODELS.has(model) ? model : "gemini-4-hydrogen";

    const formattedContents = (Array.isArray(messages) ? messages : []).map((m: any) => ({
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

    const response = await ai.models.generateContent({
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
    logger.error({ err }, "AI chat failed");
    const message = err instanceof Error ? err.message : "AI chat service encountered an error.";
    res.status(500).json({ error: message });
  }
});

/**
 * Audio transcription endpoint using gemini-3.5-transcribe.
 * Accepts microphone audio input (base64) and returns verbatim transcription.
 */
router.post("/ai/transcribe", async (req: Request, res: Response) => {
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

    const response = await ai.models.generateContent({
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
    logger.error({ err }, "Audio transcription failed");
    const message = err instanceof Error ? err.message : "Audio transcription failed.";
    res.status(500).json({ error: message });
  }
});

/**
 * Google Search Grounding endpoint using gemini-4-hydrogen with { googleSearch: {} }.
 * Provides real-time up-to-date telecom, vendor, network carrier, and technical data.
 */
router.post("/ai/search-grounding", async (req: Request, res: Response) => {
  try {
    const { query, context = "" } = req.body ?? {};

    if (!query || typeof query !== "string") {
      res.status(400).json({ error: "Search query is required." });
      return;
    }

    const prompt = context
      ? `Context: ${context}\n\nUser Question: ${query}`
      : query;

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        systemInstruction:
          "You are Digi-Touch Telecom Intelligence. Provide grounded, up-to-date, factual information " +
          "using Google Search data. Always cite sources, carriers, and references where applicable.",
      },
    });

    // Extract search grounding metadata if available
    const groundingMetadata = (response.candidates?.[0] as any)?.groundingMetadata;
    const sources = groundingMetadata?.groundingChunks?.map((chunk: any) => ({
      title: chunk.web?.title || "",
      url: chunk.web?.uri || "",
    })) || [];

    res.json({
      text: response.text ?? "",
      sources,
      searchQueries: groundingMetadata?.webSearchQueries || [],
    });
  } catch (err) {
    logger.error({ err }, "Search grounding failed");
    const message = err instanceof Error ? err.message : "Search grounding failed.";
    res.status(500).json({ error: message });
  }
});

/**
 * Structured incident & chat summarization endpoint.
 */
router.post("/ai/summarize-incident", async (req: Request, res: Response) => {
  try {
    const { transcript, title = "NOC Incident" } = req.body ?? {};

    if (!transcript) {
      res.status(400).json({ error: "Transcript is required." });
      return;
    }

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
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
    logger.error({ err }, "Incident summarization failed");
    res.status(500).json({ error: err instanceof Error ? err.message : "Summarization failed." });
  }
});

export default router;
