import { Search } from "lucide-react";
import "./search-launcher.css";

/** Always-visible search box in the top bar. It opens the same search dialog as Ctrl/⌘ + K. */
export function SearchLauncher({ onOpen }: { onOpen: () => void }) {
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "");
  return (
    <button type="button" className="gs-launch" onClick={onOpen} aria-label="Search pages and records" aria-keyshortcuts="Control+K Meta+K">
      <Search size={14} aria-hidden="true" />
      <span className="gs-launch-text">Search pages and records…</span>
      <kbd className="gs-kbd" aria-hidden="true">{mac ? "⌘" : "Ctrl"} K</kbd>
    </button>
  );
}
