export type CustomerRow = { id: number; name?: string; email?: string; company?: string; type?: string; ticketCount?: number; openCount?: number; lastTicketAt?: string | null };
export type CustomerSort = "name" | "tickets" | "open" | "last";

const t = (v?: string | null) => { const n = Date.parse(String(v ?? "")); return Number.isFinite(n) ? n : 0; };

export function sortCustomers<T extends CustomerRow>(rows: T[], key: CustomerSort, dir: "asc" | "desc" = "desc"): T[] {
  const sign = dir === "asc" ? 1 : -1;
  const val = (c: T): number | string =>
    key === "name" ? String(c.name ?? "").toLowerCase() : key === "tickets" ? Number(c.ticketCount ?? 0) : key === "open" ? Number(c.openCount ?? 0) : t(c.lastTicketAt);
  return [...rows].sort((a, b) => {
    const x = val(a), y = val(b);
    const cmp = typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number);
    return sign * cmp || a.id - b.id;
  });
}

/** Customers with at least one open ticket. */
export const hasOpenTickets = (c: CustomerRow) => Number(c.openCount ?? 0) > 0;
/** Customers whose last ticket is older than `days` (or who never raised one). */
export const dormant = (c: CustomerRow, days = 90, now = Date.now()) => !c.lastTicketAt || now - t(c.lastTicketAt) > days * 86_400_000;

export const customersCsvRows = (rows: CustomerRow[]): unknown[][] => [
  ["Name", "Email", "Company", "Type", "Tickets", "Open", "Last ticket"],
  ...rows.map((c) => [c.name, c.email, c.company, c.type, c.ticketCount ?? 0, c.openCount ?? 0, c.lastTicketAt ?? ""]),
];
