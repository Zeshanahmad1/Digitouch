import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { AUTH_LAMP_CSS } from "@/lib/auth-lamp-css";
import { LegalNotice } from "@/components/legal";
import { useCompanyName, useGetOrgSettings } from "@/lib/api-client-react";
import { LOGO_FALLBACK_SVG, resolveBrandLogo } from "@/lib/org-branding";

type Fly = { id: number; style: CSSProperties };

/** Small seeded generator, so the fireflies are the same on every render (no jumping on re-render). */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const range = (r: () => number, min: number, max: number) => min + r() * (max - min);

/** Most fireflies hover around the lamp (left side); a few wander across to the card, like the reference. */
export function makeFireflies(count = 26, seed = 7): Fly[] {
  const r = mulberry32(seed);
  const flies: Fly[] = [];
  for (let i = 0; i < count; i++) {
    const nearLamp = i < Math.round(count * 0.8);
    const size = range(r, 2, 4.5);
    flies.push({
      id: i,
      style: {
        left: `${nearLamp ? range(r, 6, 46) : range(r, 48, 94)}%`,
        top: `${nearLamp ? range(r, 22, 90) : range(r, 12, 92)}%`,
        width: size,
        height: size,
        ["--dx1" as string]: `${range(r, -70, 70)}px`,
        ["--dy1" as string]: `${range(r, -60, 60)}px`,
        ["--dx2" as string]: `${range(r, -70, 70)}px`,
        ["--dy2" as string]: `${range(r, -60, 60)}px`,
        ["--dur" as string]: `${range(r, 9, 20).toFixed(1)}s`,
        ["--blink" as string]: `${range(r, 2.6, 5.4).toFixed(1)}s`,
        ["--delay" as string]: `-${range(r, 0, 14).toFixed(1)}s`,
      } as CSSProperties,
    });
  }
  return flies;
}

function LampArt() {
  return (
    <svg viewBox="0 0 400 600" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="dtAuthCone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe08a" stopOpacity=".62" />
          <stop offset=".55" stopColor="#ffc247" stopOpacity=".2" />
          <stop offset="1" stopColor="#ffb020" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="dtAuthBulb" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#fff7cc" stopOpacity="1" />
          <stop offset=".45" stopColor="#ffd45a" stopOpacity=".55" />
          <stop offset="1" stopColor="#ffb020" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="dtAuthFloor" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#ffc247" stopOpacity=".42" />
          <stop offset="1" stopColor="#ffc247" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="dtAuthPole" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#101012" />
          <stop offset=".5" stopColor="#2b2b30" />
          <stop offset="1" stopColor="#101012" />
        </linearGradient>
        <filter id="dtAuthBlur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>
      <g className="dt-auth-light">
        <g className="dt-auth-cone">
          <polygon points="156,152 244,152 394,568 6,568" fill="url(#dtAuthCone)" filter="url(#dtAuthBlur)" />
          <polygon points="178,152 222,152 300,568 100,568" fill="url(#dtAuthCone)" opacity=".55" filter="url(#dtAuthBlur)" />
          <ellipse cx="200" cy="570" rx="196" ry="24" fill="url(#dtAuthFloor)" />
        </g>
      </g>
      <rect x="197" y="150" width="6" height="400" rx="3" fill="url(#dtAuthPole)" />
      <path d="M152 152 Q152 98 200 94 Q248 98 248 152 Z" fill="#151517" stroke="#2c2c31" strokeWidth="1.5" />
      <path d="M170 128 Q176 108 200 104" fill="none" stroke="#3a3a40" strokeWidth="2" strokeLinecap="round" opacity=".7" />
      <ellipse className="dt-auth-rim" cx="200" cy="152" rx="48" ry="5" />
      <circle className="dt-auth-bulb" cx="200" cy="160" r="26" fill="url(#dtAuthBulb)" />
      <path d="M152 554 Q200 534 248 554 L248 560 Q200 572 152 560 Z" fill="#151517" stroke="#2c2c31" strokeWidth="1.5" />
    </svg>
  );
}

const STORAGE_KEY = "dt-auth-lamp";
const BASE = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");

/**
 * Full-screen sign-in / sign-up scene. Put the Clerk <SignIn/> or <SignUp/> inside as children.
 * - The Digi-Touch logo sits above the card (Clerk's own logo is hidden in CSS).
 * - The switch under the lamp turns the light and the fireflies on/off (remembered in this browser).
 * - The form column scrolls on its own, so long forms are never clipped.
 */
export function AuthLampScene({ children, logoSrc }: { children: ReactNode; logoSrc?: string }) {
  const companyName = useCompanyName();
  const { data } = useGetOrgSettings();
  const resolvedLogo = logoSrc || resolveBrandLogo(data?.logoUrl);
  const flies = useMemo(() => makeFireflies(), []);
  const [on, setOn] = useState(true);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === "off") setOn(false);
    } catch {
      /* storage can be blocked; the lamp simply starts ON */
    }
  }, []);
  const toggle = () => {
    setOn((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  return (
    <div className={`dt-auth${on ? "" : " is-off"}`}>
      <style>{AUTH_LAMP_CSS}</style>
      <div className="dt-auth-ambient" aria-hidden="true" />
      <div className="dt-auth-lamp" aria-hidden="true">
        <LampArt />
      </div>
      <div className="dt-auth-flies" aria-hidden="true">
        {flies.map((f) => (
          <span key={f.id} className="dt-auth-fly" style={f.style} />
        ))}
      </div>
      <div className="dt-auth-scroll">
        <div className="dt-auth-col">
          <img
            className="dt-auth-brand"
            src={resolvedLogo}
            alt={companyName}
            onError={(e) => {
              if (e.currentTarget.src !== LOGO_FALLBACK_SVG) e.currentTarget.src = LOGO_FALLBACK_SVG;
            }}
          />
          <div className="dt-auth-card">{children}</div>
          <p className="dt-auth-credit">By signing in or creating an account you agree to the Terms &amp; Privacy below.</p>
          <div className="dt-auth-credit"><LegalNotice /></div>
        </div>
      </div>
      <div className="dt-auth-switch-wrap">
        <button type="button" className="dt-auth-switch" role="switch" aria-checked={on} aria-label="Lamp light" onClick={toggle}>
          <span className="dt-auth-switch-track" aria-hidden="true">
            <span className="dt-auth-switch-knob" />
          </span>
          <span>{on ? "Light ON" : "Light OFF"}</span>
        </button>
      </div>
    </div>
  );
}
