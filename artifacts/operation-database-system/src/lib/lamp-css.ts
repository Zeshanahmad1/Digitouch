/**
 * Styles for the Lamp glow. Every selector is scoped to `.dt-lamp...`, so nothing in the rest of the
 * app's CSS can be affected. Pure CSS (no animation library). Calm by design: soft light, slow reveal,
 * switched off for people who prefer reduced motion.
 */
export const LAMP_CSS = `
.dt-lamp { --dt-lamp: hsl(188 80% 46% / .5); --dt-lamp-bright: hsl(188 85% 40%); --dt-lamp-glow: hsl(188 85% 45% / .28); --dt-lamp-title: hsl(var(--foreground)); }
.dark .dt-lamp { --dt-lamp: hsl(188 95% 56% / .55); --dt-lamp-bright: hsl(186 100% 72%); --dt-lamp-glow: hsl(188 95% 55% / .3); }
.dt-lamp { pointer-events: none; overflow: hidden; z-index: 0; }
.dt-lamp-band { overflow: hidden; }
.dt-lamp-stage { position: absolute; left: 50%; top: 0; width: 100%; max-width: 64rem; height: 100%; transform: translateX(-50%); }
.dt-lamp-cone { position: absolute; inset: 0; opacity: 0; transform-origin: 50% 0; filter: blur(14px);
  background: conic-gradient(from 128deg at 50% 0%, transparent 0deg, var(--dt-lamp) 52deg, transparent 104deg, transparent 360deg);
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, transparent 92%); mask-image: linear-gradient(to bottom, #000 0%, transparent 92%);
  animation: dt-lamp-cone 1.4s .1s ease-out forwards; }
.dt-lamp-orb { position: absolute; left: 50%; top: 0; width: 70%; height: 38%; min-height: 3rem; transform: translateX(-50%); opacity: 0; filter: blur(22px);
  background: radial-gradient(ellipse at 50% 0%, var(--dt-lamp-glow), transparent 70%); animation: dt-lamp-fade 1.6s .2s ease-out forwards; }
.dt-lamp-line { position: absolute; left: 50%; top: 0; width: min(26rem, 72%); height: 2px; border-radius: 2px; opacity: 0; transform: translateX(-50%) scaleX(.45);
  background: linear-gradient(90deg, transparent, var(--dt-lamp-bright), transparent); box-shadow: 0 0 16px 2px var(--dt-lamp-glow);
  animation: dt-lamp-line 1.2s .25s ease-out forwards; }
.dt-lamp-head { position: absolute; left: 0; right: 0; text-align: center; padding: 0 1rem; opacity: 0; transform: translateY(14px); animation: dt-lamp-rise .9s .55s ease-out forwards; }
.dt-lamp-title { margin: 0; font-size: clamp(1.5rem, 3.2vw, 2.25rem); font-weight: 600; letter-spacing: -.02em; line-height: 1.15;
  background: linear-gradient(180deg, hsl(var(--foreground)), hsl(var(--foreground) / .62)); -webkit-background-clip: text; background-clip: text; color: transparent; }
.dt-lamp-sub { margin: .45rem 0 0; font-size: .8rem; color: hsl(var(--muted-foreground)); }
.dt-lamp-screen .dt-lamp-stage { height: 22rem; }
.dt-lamp-screen .dt-lamp-line { top: 2.25rem; }
.dt-lamp-screen .dt-lamp-cone { top: 2.25rem; height: calc(100% - 2.25rem); }
.dt-lamp-screen .dt-lamp-orb { top: 1.5rem; }
.dt-lamp-screen .dt-lamp-head { top: 4rem; }
@media (max-height: 779px) { .dt-lamp-screen .dt-lamp-head { display: none; } }
@keyframes dt-lamp-cone { from { opacity: 0; transform: scaleX(.55); } to { opacity: 1; transform: scaleX(1); } }
@keyframes dt-lamp-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes dt-lamp-line { from { opacity: 0; transform: translateX(-50%) scaleX(.45); } to { opacity: 1; transform: translateX(-50%) scaleX(1); } }
@keyframes dt-lamp-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
@media (prefers-reduced-motion: reduce) {
  .dt-lamp-cone, .dt-lamp-orb, .dt-lamp-line, .dt-lamp-head { animation: none; opacity: 1; transform: none; }
  .dt-lamp-line { transform: translateX(-50%); }
}
`;
