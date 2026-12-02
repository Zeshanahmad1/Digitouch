export function applySiteBackground(url?: string | null) {
  if (typeof document === "undefined") return;
  const saved = url ?? localStorage.getItem("ops-site-bg");
  if (saved && saved.trim()) {
    document.documentElement.style.setProperty("--site-backdrop", `url(${saved.trim()})`);
  } else {
    document.documentElement.style.removeProperty("--site-backdrop");
  }
}

export function applyBrandBackdrop(url?: string | null) {
  applySiteBackground(url);
}
