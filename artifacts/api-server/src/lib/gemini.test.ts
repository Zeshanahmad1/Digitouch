import test from "node:test";
import assert from "node:assert/strict";
import { classifyGeminiError, isGeminiConfigured, resolveGeminiApiKey } from "./gemini.ts";

test("resolveGeminiApiKey strips quotes/whitespace and rejects placeholder strings", () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGoogle = process.env.GOOGLE_API_KEY;
  try {
    process.env.GEMINI_API_KEY = '  "your_gemini_api_key"  ';
    delete process.env.GOOGLE_API_KEY;
    assert.equal(resolveGeminiApiKey(), "");
    assert.equal(isGeminiConfigured(), false);

    process.env.GEMINI_API_KEY = "  'AIzaSyDemoRealLookingKey12345' ";
    assert.equal(resolveGeminiApiKey(), "AIzaSyDemoRealLookingKey12345");
    assert.equal(isGeminiConfigured(), true);

    delete process.env.GEMINI_API_KEY;
    process.env.GOOGLE_API_KEY = '"AIzaSyFallbackKey98765"';
    assert.equal(resolveGeminiApiKey(), "AIzaSyFallbackKey98765");
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevGoogle === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = prevGoogle;
  }
});

test("classifyGeminiError classifies API_KEY_INVALID, PERMISSION_DENIED, RESOURCE_EXHAUSTED, NOT_FOUND, and AbortError", () => {
  const apiKeyErr = new Error(
    '{"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT","details":[{"@type":"type.googleapis.com/google.rpc.ErrorInfo","reason":"API_KEY_INVALID"}]}}',
  );
  const c1 = classifyGeminiError(apiKeyErr);
  assert.equal(c1.code, "API_KEY_INVALID");
  assert.equal(c1.status, 400);
  assert.match(c1.userMessage, /Settings > Secrets/);

  const c2 = classifyGeminiError(Object.assign(new Error("PERMISSION_DENIED"), { status: 403 }));
  assert.equal(c2.code, "PERMISSION_DENIED");
  assert.equal(c2.status, 403);
  assert.match(c2.userMessage, /Settings > Secrets/);

  const c3 = classifyGeminiError(Object.assign(new Error("RESOURCE_EXHAUSTED quota exceeded"), { status: 429 }));
  assert.equal(c3.code, "RESOURCE_EXHAUSTED");
  assert.equal(c3.status, 429);

  const c4 = classifyGeminiError(Object.assign(new Error("Model not found (NOT_FOUND)"), { status: 404 }));
  assert.equal(c4.code, "NOT_FOUND");
  assert.equal(c4.status, 404);

  const abortErr = new Error("Request aborted");
  abortErr.name = "AbortError";
  const c5 = classifyGeminiError(abortErr);
  assert.equal(c5.code, "ABORTED");
  assert.equal(c5.status, 504);
});
