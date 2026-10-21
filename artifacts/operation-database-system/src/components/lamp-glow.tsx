import type { CSSProperties } from "react";
import { LAMP_CSS } from "@/lib/lamp-css";

type Props = {
  /** "screen": a full-screen glow with an optional heading (sign-in, sign-up). "band": a slim glow above a page header. */
  variant?: "screen" | "band";
  title?: string;
  sub?: string;
};

/**
 * Decorative lamp light. It never takes clicks, is hidden from screen readers, and its styles live
 * entirely under `.dt-lamp*`, so the rest of the app's CSS is untouched.
 * `screen` is placed as the FIRST child of a positioned, isolated container so the content paints above it.
 */
export function LampGlow({ variant = "screen", title, sub }: Props) {
  const isScreen = variant === "screen";
  // Inline so it still wins over container rules such as ".x > :not(p) { position: relative }".
  const style: CSSProperties = isScreen ? { position: "absolute", inset: 0 } : { position: "relative", height: 64, marginBottom: -12 };
  return (
    <div
      aria-hidden="true"
      className={`dt-lamp ${isScreen ? "dt-lamp-screen" : "dt-lamp-band"}`}
      style={style}
    >
      <style>{LAMP_CSS}</style>
      <div className="dt-lamp-stage">
        <div className="dt-lamp-cone" />
        <div className="dt-lamp-orb" />
        <div className="dt-lamp-line" />
        {isScreen && title && (
          <div className="dt-lamp-head">
            <h2 className="dt-lamp-title">{title}</h2>
            {sub && <p className="dt-lamp-sub">{sub}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
