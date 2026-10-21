/**
 * Keeps telecom jargon untouched by machine translation: terms are swapped for neutral
 * tokens before translating and put back afterwards.
 */
export const TELECOM_TERMS = [
  "BGP Peering", "Splice Tray", "MW Link", "BTS", "SFP", "ODF", "VSWR", "OTDR", "BGP", "OSPF", "MPLS", "VLAN", "DWDM", "OLT", "ONT",
  "RSSI", "SNR", "NOC", "SLA", "NMS", "OSS", "PoP", "SDH", "LOS", "BER", "ODU", "IDU", "eNodeB", "gNodeB", "RRU", "BBU", "FTTH", "GPON",
];

const sorted = [...TELECOM_TERMS].sort((a, b) => b.length - a.length);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MATCH = new RegExp(`(?<![A-Za-z0-9])(${sorted.map(escape).join("|")})(?![A-Za-z0-9])`, "gi");
const TOKEN = /ZXT(\d+)Z/g;

export type Protected = { text: string; map: string[] };

export function protectTerms(text: string): Protected {
  const map: string[] = [];
  const out = String(text ?? "").replace(MATCH, (hit) => {
    map.push(hit);
    return `ZXT${map.length - 1}Z`;
  });
  return { text: out, map };
}

export function restoreTerms(translated: string, map: string[]): string {
  return String(translated ?? "").replace(TOKEN, (whole, i) => map[Number(i)] ?? whole);
}
