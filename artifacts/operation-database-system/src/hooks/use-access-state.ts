import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

/**
 * What the Cloud Administrator has set for the app. This replaces the old
 * per-user page-lock hook. Everything is global and comes from the server:
 *
 *   enabled === false  → page is switched OFF (hidden + blocked)
 *   locked === true    → page shows the 🔐 icon and cannot be opened
 *   readOnly === true  → page opens but every change is refused
 *
 * The server only returns pages that differ from the defaults, and nothing is
 * ever hard-coded here — so no lock icon can appear unless it was set.
 */
export type PageFlags = { enabled?: false; locked?: true; readOnly?: true };
export type AccessState = {
  maintenance: { enabled: boolean; note: string };
  pages: Record<string, PageFlags>;
  cloudAdmin: boolean;
};

/** "/chat/123" → "/chat" so nested routes follow their parent page. */
export function pageIdFor(location: string): string {
  const first = location.split("?")[0].split("/").filter(Boolean)[0];
  return first ? `/${first}` : "/";
}

export function useAccessState(enabled = true) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["access-state"],
    queryFn: () => apiFetch<AccessState>("/access/state"),
    refetchInterval: poll(10000),
    refetchOnWindowFocus: true,
    retry: false,
    enabled,
  });

  // Instant refresh when the Cloud Administrator changes something (polling above is the fallback).
  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") return;
    const source = new EventSource("/api/realtime/stream", { withCredentials: true });
    const refresh = () => void qc.invalidateQueries({ queryKey: ["access-state"] });
    source.addEventListener("access-changed", refresh);
    // A profile / role / status change: re-validate the signed-in person everywhere.
    source.addEventListener("member-changed", () => void qc.invalidateQueries());
    return () => source.close();
  }, [enabled, qc]);

  const pages = query.data?.pages ?? {};
  const flagsFor = (location: string): PageFlags => pages[pageIdFor(location)] ?? {};
  return {
    state: query.data,
    flagsFor,
    isDisabled: (location: string) => flagsFor(location).enabled === false,
    isLocked: (location: string) => flagsFor(location).locked === true,
    isReadOnly: (location: string) => flagsFor(location).readOnly === true,
  };
}

/** Maintenance flag that works without signing in (start page, sign-in, portal). */
export function usePublicMaintenance() {
  return useQuery({
    queryKey: ["public-maintenance"],
    queryFn: () => apiFetch<{ enabled: boolean; note: string; message: string }>("/public/maintenance"),
    refetchInterval: poll(10000),
    refetchOnWindowFocus: true,
    retry: false,
  });
}
