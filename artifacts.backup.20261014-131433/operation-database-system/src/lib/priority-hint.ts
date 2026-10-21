export type Priority = "low" | "medium" | "high" | "urgent";

const URGENT = /\b(outage|down|urgent|emergency|critical|breach|hacked|not working at all|cannot access|can't access|production)\b/i;
const HIGH = /\b(asap|blocked|failed|failure|error|broken|unable|cannot|can't|escalat\w*|delay\w*|overdue)\b/i;
const LOW = /\b(question|inquiry|enquiry|feedback|suggestion|information|how to|thanks?)\b/i;

/** A suggestion only; the operator always decides. Returns null when nothing stands out. */
export function suggestPriority(subject: string, body = ""): Priority | null {
  const text = `${subject} ${body}`.trim();
  if (!text) return null;
  if (URGENT.test(text)) return "urgent";
  if (HIGH.test(text)) return "high";
  if (LOW.test(text)) return "low";
  return null;
}
