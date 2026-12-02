import { apiFetch, apiUrl, deviceId } from "./api-fetch";
import type { ColumnField, RateSheet, SheetRow, SheetSettings, TableCell, Workspace } from "./billing-core";

export interface SheetMeta {
  id: string;
  version: number;
  name: string;
  filename: string;
  uploaded_by: string;
  uploaded_at: string;
  rows: number;
}

export interface ParsedSheet {
  name: string;
  headers: string[];
  mapping: ColumnField[];
  rows: TableCell[][];
}

export const billingApi = {
  workspace(since?: number): Promise<{ workspace?: Workspace; unchanged?: boolean; version?: number; canManage: boolean; role?: string }> {
    const q = since !== undefined ? `?since=${since}` : "";
    return apiFetch(`/billing/workspace${q}`);
  },
  saveWorkspace(baseVersion: number, workspace: Omit<Workspace, "version">): Promise<{ version: number }> {
    return apiFetch("/billing/workspace", {
      method: "PUT",
      body: JSON.stringify({ baseVersion, workspace }),
    });
  },
  parse(filename: string, data_base64: string): Promise<{ filename: string; sheets: ParsedSheet[] }> {
    return apiFetch("/billing/parse", {
      method: "POST",
      body: JSON.stringify({ filename, data_base64 }),
    });
  },
  sheets(): Promise<{ sheets: SheetMeta[]; canManage: boolean }> {
    return apiFetch("/billing/sheets");
  },
  createSheet(body: { name: string; filename: string; settings: SheetSettings; rows: SheetRow[] }): Promise<{ sheet: RateSheet }> {
    return apiFetch("/billing/sheets", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },
  getSheet(id: string): Promise<{ sheet: RateSheet }> {
    return apiFetch(`/billing/sheets/${encodeURIComponent(id)}`);
  },
  saveSheet(id: string, body: { baseVersion: number; name?: string; settings?: SheetSettings; rows?: SheetRow[] }): Promise<{ version: number }> {
    return apiFetch(`/billing/sheets/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  },
  deleteSheet(id: string): Promise<{ ok: boolean }> {
    return apiFetch(`/billing/sheets/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};

export async function downloadExport(
  body: { kind: "matrix" } | { kind: "sheet"; sheetId: string; compareWith?: string },
): Promise<{ blob: Blob; filename: string }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const did = deviceId();
  if (did) headers["X-Device-Id"] = did;
  try {
    const uid = window.localStorage.getItem("dt_local_uid");
    if (uid && uid !== "signed_out") headers["X-Local-User"] = uid;
  } catch { /* ignore */ }

  const res = await fetch(apiUrl("/billing/export"), {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = `Download failed (${res.status}).`;
    try {
      const json = await res.json() as { error?: string };
      if (json?.error) msg = json.error;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  const cd = res.headers.get("Content-Disposition") ?? "";
  const m = /filename="([^"]+)"/.exec(cd);
  return {
    blob: await res.blob(),
    filename: m?.[1] || (body.kind === "matrix" ? "billing-routing.xlsx" : "rate-sheet.xlsx"),
  };
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
