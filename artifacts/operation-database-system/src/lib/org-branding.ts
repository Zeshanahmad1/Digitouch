import { useEffect } from "react";
import { useGetOrgSettings, type OrgSettings } from "@/lib/api-client-react";

const BASE = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");

export const DEFAULT_LOGO_PATH = `${BASE}/digi-touch-logo.jpg`;
export const DEFAULT_FAVICON_PATH = `${BASE}/favicon.svg`;

export const LOGO_FALLBACK_SVG =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#0f172a"/><path d="M18 16h15a16 16 0 0 1 0 32H18" fill="none" stroke="#f8fafc" stroke-width="6.5" stroke-linecap="round"/><circle cx="20" cy="28" r="5" fill="#ef4444"/></svg>',
  );

export const BRAND_COLOR_PRESETS = [
  { name: "Digi-Touch Emerald", hsl: "174 70% 32%", hex: "#188b7f" },
  { name: "Telecom Blue", hsl: "217 85% 48%", hex: "#1264e3" },
  { name: "Indigo Core", hsl: "243 72% 54%", hex: "#4334df" },
  { name: "Amber Command", hsl: "36 90% 42%", hex: "#cc7a0a" },
  { name: "Crimson Shield", hsl: "346 78% 46%", hex: "#d11944" },
  { name: "Slate Steel", hsl: "215 28% 36%", hex: "#425776" },
] as const;

export function resolveBrandLogo(logoUrl?: string | null): string {
  const trimmed = String(logoUrl ?? "").trim();
  return trimmed || DEFAULT_LOGO_PATH;
}

export function resolveFavicon(faviconUrl?: string | null): string {
  const trimmed = String(faviconUrl ?? "").trim();
  return trimmed || DEFAULT_FAVICON_PATH;
}

export function parseHslTriplet(triplet?: string | null): { h: number; s: number; l: number } | null {
  const m = String(triplet ?? "")
    .trim()
    .match(/^(\d{1,3})\s+(\d{1,3})%\s+(\d{1,3})%$/);
  if (!m) return null;
  const h = Math.min(360, Math.max(0, Number(m[1])));
  const s = Math.min(100, Math.max(0, Number(m[2])));
  const l = Math.min(100, Math.max(0, Number(m[3])));
  return { h, s, l };
}

export function hslTripletToHex(triplet?: string | null): string {
  const parsed = parseHslTriplet(triplet);
  if (!parsed) return "#188b7f";
  const h = parsed.h;
  const s = parsed.s / 100;
  const l = parsed.l / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function hexToHslTriplet(hex: string): string {
  const clean = hex.replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "174 70% 32%";
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  h = Math.round(h * 60);
  if (h < 0) h += 360;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return `${h} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

export async function fileToResizedDataUrl(file: File, maxDim = 256, mime: "image/png" | "image/jpeg" = "image/png"): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });

  if (file.type === "image/svg+xml" && dataUrl.length <= 100_000) {
    return dataUrl;
  }

  return await new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error("The selected file is not a valid image."));
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
      const w = Math.max(1, Math.round((img.width || maxDim) * scale));
      const h = Math.max(1, Math.round((img.height || maxDim) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL(mime, mime === "image/jpeg" ? 0.86 : undefined));
    };
    img.src = dataUrl;
  });
}

/** Applies Organization Settings (brand color, favicon, title, default theme) onto the document root. */
export function applyOrgBrandingToDocument(org?: Partial<OrgSettings> | null) {
  if (typeof document === "undefined" || !org) return;
  const root = document.documentElement;

  const companyName = String(org.companyName ?? "").trim() || "Digi-Touch";
  document.title = `${companyName} Operations`;

  const favicon = resolveFavicon(org.faviconUrl);
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  if (link.href !== favicon) {
    link.href = favicon;
  }

  const triplet = parseHslTriplet(org.primaryColor);
  const isDefaultColor = !triplet || String(org.primaryColor).trim() === "174 70% 32%";
  if (triplet && !isDefaultColor) {
    const cssHsl = `${triplet.h} ${triplet.s}% ${triplet.l}%`;
    const isDark = root.classList.contains("dark");
    const effectiveL = isDark ? Math.max(54, triplet.l) : triplet.l;
    const effectiveHsl = `${triplet.h} ${triplet.s}% ${effectiveL}%`;
    root.style.setProperty("--primary", effectiveHsl);
    root.style.setProperty("--ring", effectiveHsl);
    root.style.setProperty("--primary-foreground", effectiveL > 56 ? "222 47% 11%" : "210 40% 98%");
    root.style.setProperty("--sidebar-primary", `${triplet.h} ${Math.min(92, Math.max(55, triplet.s))}% ${Math.max(58, triplet.l)}%`);
    root.style.setProperty("--sidebar-ring", cssHsl);
  } else {
    root.style.removeProperty("--primary");
    root.style.removeProperty("--ring");
    root.style.removeProperty("--primary-foreground");
    root.style.removeProperty("--sidebar-primary");
    root.style.removeProperty("--sidebar-ring");
  }

  root.dataset.loginBackdrop = org.loginBackdrop || "circuit";
}

export function useApplyOrgBranding() {
  const { data } = useGetOrgSettings();
  useEffect(() => {
    applyOrgBrandingToDocument(data);
    // Apply org default theme preset only if the user hasn't explicitly chosen a personal override
    try {
      const personal = localStorage.getItem("ops-ui-theme");
      if (!personal && (data?.themePreset === "light" || data?.themePreset === "dark")) {
        window.dispatchEvent(new CustomEvent("ops-theme-change", { detail: { theme: data.themePreset } }));
      }
    } catch {
      /* ignore */
    }
    const observer = new MutationObserver(() => applyOrgBrandingToDocument(data));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [data]);
}
