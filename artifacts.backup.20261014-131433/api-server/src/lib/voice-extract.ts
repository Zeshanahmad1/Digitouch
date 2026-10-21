/** Pulls structured fields out of an (already English) voice-note transcript. */
export type VoiceFields = { siteId: string | null; rssiDbm: number | null; fiberDistanceMeters: number | null };

const NUM_WORDS: Record<string, string> = { zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };

export function extractVoiceFields(transcript: string): VoiceFields {
  const t = String(transcript ?? "").replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine)\b/gi, (w) => NUM_WORDS[w.toLowerCase()]);
  const site = t.match(/\bsite(?:\s*id)?\s*(?:is|number|no\.?|:)?\s*([A-Za-z]{1,4})[\s-]?(\d{2,6})\b/i);
  const rssi = t.match(/\brssi\b\s*(?:is|of|was|:)?\s*(minus\s*|-)?\s*(\d{2,3}(?:\.\d+)?)/i);
  const dist = t.match(/\b(\d+(?:\.\d+)?)\s*(km|kilomet(?:er|re)s?|m|meters?|metres?)\b/i);

  let rssiDbm: number | null = null;
  if (rssi) {
    const value = Number(rssi[2]);
    rssiDbm = rssi[1] || value > 0 ? -Math.abs(value) : value; // RSSI in dBm is negative
  }
  let fiberDistanceMeters: number | null = null;
  if (dist && /\b(fib(?:er|re)|cut|otdr|distance|span|away)\b/i.test(t)) {
    const n = Number(dist[1]);
    fiberDistanceMeters = Math.round(/^k/i.test(dist[2]) ? n * 1000 : n);
  }
  return { siteId: site ? `${site[1].toUpperCase()}-${site[2]}` : null, rssiDbm, fiberDistanceMeters };
}
