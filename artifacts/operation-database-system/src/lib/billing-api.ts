/** Typed calls to the /billing API (see api-server/src/lib/billing-router.ts). */
import { apiFetch, apiUrl } from "@/lib/api-fetch";
import type { ColumnField, RateSheet, TableCell, Workspace } from "@/lib/billing-core";

export interface WorkspaceReply {
  workspace?: Workspace;
  unchanged?: boolean;
  version?: number;
  canManage: boolean;
  role: string;
}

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
  workspace: (since?: number) => apiFetch<WorkspaceReply>(`/billing/workspace${since === undefined ? "" : `?since=${since}`}`),
  saveWorkspace: (baseVersion: number, workspace: Omit<Workspace, "version">) =>
    apiFetch<{ version: number }>("/billing/workspace", { method: "PUT", body: JSON.stringify({ baseVersion, workspace }) }),
  parse: (filename: string, data_base64: string) =>
    apiFetch<{ filename: string; sheets: ParsedSheet[] }>("/billing/parse", { method: "POST", body: JSON.stringify({ filename, data_base64 }) }),
  sheets: () => apiFetch<{ sheets: SheetMeta[]; canManage: boolean }>("/billing/sheets"),
  sheet: (id: string) => apiFetch<{ sheet: RateSheet }>(`/billing/sheets/${id}`),
  createSheet: (body: { name: string; filename: string; settings: RateSheet["settings"]; rows: RateSheet["rows"] }) =>
    apiFetch<{ sheet: RateSheet }>("/billing/sheets", { method: "POST", body: JSON.stringify(body) }),
  saveSheet: (id: string, baseVersion: number, body: { name?: string; settings?: RateSheet["settings"]; rows?: RateSheet["rows"] }) =>
    apiFetch<{ version: number }>(`/billing/sheets/${id}`, { method: "PUT", body: JSON.stringify({ baseVersion, ...body }) }),
  deleteSheet: (id: string) => apiFetch<{ ok: boolean }>(`/billing/sheets/${id}`, { method: "DELETE" }),
};

/** Requests a styled .xlsx and returns the bytes with the file name chosen by the server. */
export async function downloadExport(body: { kind: "sheet"; sheetId: string; compareWith: string } | { kind: "matrix" }): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(apiUrl("/billing/export"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let message = `Download failed (${response.status}).`;
    try {
      const data = (await response.json()) as { error?: unknown };
      if (data && typeof data.error === "string") message = data.error;
    } catch {
      /* keep the generic message */
    }
    throw new Error(message);
  }
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(disposition);
  return { blob: await response.blob(), filename: match ? match[1] : "billing-routing.xlsx" };
}

/** Hands a downloaded file to the browser. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** File to base64 text (no data: prefix). */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.onload = () => {
      const text = String(reader.result ?? "");
      resolve(text.slice(text.indexOf(",") + 1));
    };
    reader.readAsDataURL(file);
  });
}
