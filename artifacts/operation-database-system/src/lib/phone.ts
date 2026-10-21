/** "+92 300 1234567" -> "+923001234567". Only international (E.164) numbers; same rule as the server. */
export function normalizePhone(raw: unknown): string | null {
  const t = String(raw ?? "").replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(t) ? t : null;
}
