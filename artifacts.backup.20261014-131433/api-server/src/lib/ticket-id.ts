// artifacts/api-server/src/lib/ticket-id.ts
/**
 * Ticket ID mask: DTT-XXXXXX  (exactly six digits, e.g. DTT-123456).
 *
 * Pure module: no database, no network, so it is unit-testable on its own.
 * The generator is collision-safe against a caller-supplied set of used IDs
 * and uses a CSPRNG (crypto.randomInt) rather than Math.random.
 */
import { randomInt } from "node:crypto";

export const TICKET_ID_PREFIX = "DTT";
export const TICKET_ID_DIGITS = 6;

/** Strict mask. Anchored, case-sensitive, no whitespace tolerance. */
export const TICKET_ID_PATTERN = /^DTT-\d{6}$/;

/** Same mask, but unanchored: finds IDs inside subjects / mail bodies. */
export const TICKET_ID_SEARCH_PATTERN = /\bDTT-(\d{6})\b/gi;

export function isValidTicketId(value: unknown): value is string {
  return typeof value === "string" && TICKET_ID_PATTERN.test(value);
}

export function formatTicketId(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 999_999) {
    throw new RangeError(`Ticket sequence out of range: ${sequence}`);
  }
  return `${TICKET_ID_PREFIX}-${String(sequence).padStart(TICKET_ID_DIGITS, "0")}`;
}

export function assertValidTicketId(value: string): string {
  if (!isValidTicketId(value)) {
    throw new Error(`Generated ticket ID "${value}" does not match DTT-XXXXXX`);
  }
  return value;
}

/** Finds every DTT-XXXXXX in the given texts, normalised to upper case. */
export function extractTicketIds(
  ...inputs: Array<string | null | undefined>
): string[] {
  const found = new Set<string>();
  for (const input of inputs) {
    if (!input) continue;
    for (const match of String(input).matchAll(TICKET_ID_SEARCH_PATTERN)) {
      found.add(`${TICKET_ID_PREFIX}-${match[1]}`);
    }
  }
  return [...found];
}

/**
 * Picks an unused DTT-XXXXXX. Random first (hard to guess, no ordering leak);
 * falls back to a linear scan so it still terminates when the space is dense.
 * Throws only when all 1,000,000 IDs are taken.
 */
export function generateTicketId(used: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = formatTicketId(randomInt(0, 1_000_000));
    if (!used.has(candidate)) return assertValidTicketId(candidate);
  }
  const start = randomInt(0, 1_000_000);
  for (let offset = 0; offset < 1_000_000; offset += 1) {
    const candidate = formatTicketId((start + offset) % 1_000_000);
    if (!used.has(candidate)) return assertValidTicketId(candidate);
  }
  throw new Error("Ticket ID space DTT-000000..DTT-999999 is exhausted");
}
