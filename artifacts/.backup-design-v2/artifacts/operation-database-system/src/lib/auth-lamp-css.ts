/**
 * Styles for the Lamp sign-in / sign-up screen (dark scene, floor lamp on the left with an ON/OFF switch
 * under it, fireflies moving around it, glass card on the right). Every selector is scoped to `.dt-auth...`,
 * so the rest of the app's CSS is untouched. Pure CSS, no animation library. Motion is switched off for
 * people who prefer reduced motion. Clerk's own elements (`.cl-*`) are restyled ONLY inside `.dt-auth`.
 * The form column scrolls by itself, so long forms (sign-up, verification) never get clipped.
 */
const CLEAR = ["cl-main", "cl-card", "cl-header", "cl-form", "cl-formField", "cl-formFieldRow", "cl-socialButtons", "cl-dividerRow", "cl-footer", "cl-footerAction", "cl-footerPages"]
  .map((c) => `.dt-auth-card .${c}`)
  .join(", ");

export const AUTH_LAMP_CSS = `
.dt-auth, .dt-auth *, .dt-auth *::before, .dt-auth *::after { box-sizing: border-box; }
.dt-auth { --lamp-h: min(80vh, 700px); --lamp-left: clamp(2%, 13vw, 20%); --lamp-bottom: 4.5rem;
  position: fixed; inset: 0; z-index: 0; isolation: isolate; overflow: hidden; color: #f4f4f5; font-family: "DM Sans", system-ui, sans-serif;
  background-color: #06080c; background-image: var(--dt-brand-image, none); background-size: var(--dt-brand-size, auto);
  background-position: var(--dt-brand-pos, 0 0); background-repeat: var(--dt-brand-repeat, repeat); }
.dt-auth-ambient { position: absolute; inset: 0; z-index: 0; pointer-events: none; opacity: 1; transition: opacity .7s ease;
  background: radial-gradient(ellipse 60% 70% at 24% 62%, rgba(250, 190, 60, .14), transparent 70%); }
.dt-auth-lamp { position: absolute; left: var(--lamp-left); bottom: var(--lamp-bottom); height: var(--lamp-h); aspect-ratio: 400 / 600; z-index: 0; pointer-events: none; }
.dt-auth-lamp svg { width: 100%; height: 100%; display: block; overflow: visible; }
.dt-auth-light { opacity: 1; transition: opacity .55s ease; }
.dt-auth-cone { transform-origin: 200px 150px; animation: dt-auth-flicker 7s ease-in-out infinite; }
.dt-auth-bulb { opacity: 1; transition: opacity .45s ease; }
.dt-auth-rim { fill: #ffe9a8; transition: fill .45s ease; }
.dt-auth-flies { position: absolute; inset: 0; z-index: 1; pointer-events: none; opacity: 1; transition: opacity .6s ease; }
.dt-auth-fly { position: absolute; border-radius: 50%; background: #fde68a; opacity: 0; will-change: transform, opacity;
  box-shadow: 0 0 6px 2px rgba(253, 224, 71, .75), 0 0 16px 6px rgba(250, 204, 21, .35);
  animation: dt-auth-drift var(--dur) ease-in-out var(--delay) infinite, dt-auth-blink var(--blink) ease-in-out var(--delay) infinite; }
.dt-auth.is-off .dt-auth-ambient, .dt-auth.is-off .dt-auth-light, .dt-auth.is-off .dt-auth-bulb, .dt-auth.is-off .dt-auth-flies { opacity: 0; }
.dt-auth.is-off .dt-auth-rim { fill: #2b2b30; }
.dt-auth-scroll { position: absolute; inset: 0; z-index: 2; display: flex; justify-content: flex-end; overflow-x: hidden; overflow-y: auto;
  padding: 2rem clamp(1rem, 8vw, 7rem); scrollbar-width: thin; scrollbar-color: #3f3f46 transparent; }
.dt-auth-col { width: 440px; max-width: 100%; margin-top: auto; margin-bottom: auto; display: flex; flex-direction: column; align-items: center; }
.dt-auth-brand { display: block; width: 84px; height: auto; max-height: 92px; margin: 0 0 1rem; object-fit: contain; border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, .12); box-shadow: 0 10px 30px -8px rgba(0, 0, 0, .8), 0 0 24px -4px rgba(250, 204, 21, .25); }
.dt-auth-card { position: relative; width: 100%; }
.dt-auth-credit { margin: 1rem 0 0; text-align: center; font-size: 11px; color: #71717a; }
.dt-auth-switch-wrap { position: absolute; z-index: 3; left: calc(var(--lamp-left) + var(--lamp-h) / 3); bottom: 1.1rem; transform: translateX(-50%); }
.dt-auth-switch { position: relative; display: inline-flex; align-items: center; gap: .6rem; padding: .45rem .85rem .45rem .5rem; cursor: pointer; font: inherit; font-size: 12px; font-weight: 700; letter-spacing: .02em; white-space: nowrap;
  color: #e4e4e7; background: rgba(24, 24, 27, .85); border: 1px solid rgba(255, 255, 255, .12); border-radius: 999px; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.dt-auth-switch:hover { border-color: rgba(250, 204, 21, .5); }
.dt-auth-switch:focus-visible { outline: 2px solid #facc15; outline-offset: 3px; }
.dt-auth-switch-track { position: relative; width: 40px; height: 22px; border-radius: 999px; background: #52525b; transition: background .3s ease, box-shadow .3s ease; }
.dt-auth-switch-knob { position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #f4f4f5; transition: transform .3s ease; }
.dt-auth-switch[aria-checked="true"] .dt-auth-switch-track { background: #facc15; box-shadow: 0 0 14px rgba(250, 204, 21, .6); }
.dt-auth-switch[aria-checked="true"] .dt-auth-switch-knob { transform: translateX(18px); background: #1a1405; }
.dt-auth-card .cl-rootBox { width: 100%; display: flex; justify-content: center; }
.dt-auth-card .cl-logoBox { display: none !important; }
.dt-auth-card .cl-cardBox { width: 100% !important; max-width: 100% !important; background: rgba(24, 24, 27, .82) !important; color: #f4f4f5 !important; border: 1px solid rgba(255, 255, 255, .09) !important;
  border-radius: 18px !important; box-shadow: 0 24px 60px -12px rgba(0, 0, 0, .75), 0 0 0 1px rgba(250, 204, 21, .05) !important; -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px); }
${CLEAR} { background: transparent !important; box-shadow: none !important; border: 0 !important; color: inherit; }
.dt-auth-card .cl-footer { margin-top: 1rem !important; }
.dt-auth-card .cl-footer * { background: transparent !important; box-shadow: none !important; }
.dt-auth-card .cl-card { padding: 1.75rem 1.75rem 1.25rem !important; }
.dt-auth-card .cl-header { text-align: center; }
.dt-auth-card .cl-headerTitle { font-size: 1.5rem; }
.dt-auth-card .cl-headerTitle { color: #fafafa !important; font-weight: 700; letter-spacing: -.01em; }
.dt-auth-card .cl-headerSubtitle, .dt-auth-card .cl-footerActionText, .dt-auth-card .cl-dividerText, .dt-auth-card .cl-formFieldHintText { color: #a1a1aa !important; }
.dt-auth-card .cl-formFieldLabel, .dt-auth-card .cl-socialButtonsBlockButtonText { color: #e4e4e7 !important; }
.dt-auth-card .cl-formFieldInput, .dt-auth-card .cl-otpCodeFieldInput { background-color: rgba(39, 39, 42, .9) !important; color: #f4f4f5 !important; caret-color: #facc15; border: 1px solid rgba(255, 255, 255, .09) !important; border-radius: 10px !important; }
.dt-auth-card .cl-formFieldInput::placeholder { color: #71717a !important; opacity: 1; }
.dt-auth-card .cl-formFieldInput:focus, .dt-auth-card .cl-otpCodeFieldInput:focus { border-color: #facc15 !important; box-shadow: 0 0 0 3px rgba(250, 204, 21, .22) !important; outline: none !important; }
.dt-auth-card .cl-formFieldInput:-webkit-autofill, .dt-auth-card .cl-formFieldInput:-webkit-autofill:hover, .dt-auth-card .cl-formFieldInput:-webkit-autofill:focus {
  -webkit-text-fill-color: #f4f4f5 !important; caret-color: #facc15; -webkit-box-shadow: 0 0 0 1000px #27272a inset !important; box-shadow: 0 0 0 1000px #27272a inset !important; transition: background-color 9999s ease-out 0s; }
.dt-auth-card .cl-formButtonPrimary { background: #facc15 !important; color: #1a1405 !important; font-weight: 700; border-radius: 10px !important; box-shadow: 0 6px 18px -6px rgba(250, 204, 21, .55) !important; }
.dt-auth-card .cl-formButtonPrimary:hover { background: #fde047 !important; }
.dt-auth-card .cl-socialButtonsBlockButton { background: rgba(39, 39, 42, .9) !important; border: 1px solid rgba(255, 255, 255, .09) !important; border-radius: 10px !important; }
.dt-auth-card .cl-socialButtonsBlockButton:hover { background: rgba(63, 63, 70, .95) !important; }
.dt-auth-card .cl-providerIcon__github, .dt-auth-card .cl-providerIcon__apple { filter: invert(1); }
.dt-auth-card .cl-socialButtons { display: grid !important; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: .6rem; }
.dt-auth-card .cl-dividerText { text-transform: uppercase; letter-spacing: .1em; font-size: 10px; }
.dt-auth-card .cl-formFieldInput__identifier, .dt-auth-card .cl-formFieldInput__username, .dt-auth-card .cl-formFieldInput__firstName, .dt-auth-card .cl-formFieldInput__lastName {
  padding-left: 2.6rem !important; background-repeat: no-repeat; background-position: .85rem center; background-size: 16px 16px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23a1a1aa' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2'/%3E%3Ccircle cx='12' cy='7' r='4'/%3E%3C/svg%3E"); }
.dt-auth-card .cl-formFieldInput__emailAddress {
  padding-left: 2.6rem !important; background-repeat: no-repeat; background-position: .85rem center; background-size: 16px 16px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23a1a1aa' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='2' y='4' width='20' height='16' rx='2'/%3E%3Cpath d='m22 7-10 6L2 7'/%3E%3C/svg%3E"); }
.dt-auth-card .cl-formFieldInput__password, .dt-auth-card .cl-formFieldInput__confirmPassword, .dt-auth-card .cl-formFieldInput__newPassword {
  padding-left: 2.6rem !important; background-repeat: no-repeat; background-position: .85rem center; background-size: 16px 16px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23a1a1aa' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='11' width='18' height='11' rx='2'/%3E%3Cpath d='M7 11V7a5 5 0 0 1 10 0v4'/%3E%3C/svg%3E"); }
.dt-auth-card .cl-dividerLine { background: rgba(255, 255, 255, .1) !important; }
.dt-auth-card .cl-footerActionLink, .dt-auth-card .cl-formFieldAction, .dt-auth-card .cl-identityPreviewEditButton, .dt-auth-card .cl-formResendCodeLink { color: #facc15 !important; }
.dt-auth-card .cl-formFieldInputShowPasswordButton, .dt-auth-card .cl-identityPreviewText, .dt-auth-card .cl-formFieldInputShowPasswordIcon { color: #d4d4d8 !important; }
.dt-auth-card .cl-alert { background: rgba(248, 113, 113, .12) !important; border: 1px solid rgba(248, 113, 113, .35) !important; }
.dt-auth-card .cl-alertText, .dt-auth-card .cl-formFieldErrorText { color: #fca5a5 !important; }
@media (max-width: 860px) {
  .dt-auth { --lamp-h: 70vh; --lamp-left: 50%; --lamp-bottom: 1rem; }
  .dt-auth-lamp { transform: translateX(-50%); opacity: .5; }
  .dt-auth-scroll { justify-content: center; padding-top: 3.5rem; }
  .dt-auth-switch-wrap { left: auto; right: .75rem; top: .75rem; bottom: auto; transform: none; }
}
@keyframes dt-auth-drift { 0% { transform: translate(0, 0); } 33% { transform: translate(var(--dx1), var(--dy1)); } 66% { transform: translate(var(--dx2), var(--dy2)); } 100% { transform: translate(0, 0); } }
@keyframes dt-auth-blink { 0%, 100% { opacity: 0; } 25% { opacity: .95; } 50% { opacity: .25; } 75% { opacity: 1; } }
@keyframes dt-auth-flicker { 0%, 100% { opacity: 1; } 46% { opacity: .93; } 50% { opacity: .84; } 54% { opacity: .95; } }
@media (prefers-reduced-motion: reduce) {
  .dt-auth-fly { animation: none; opacity: .75; }
  .dt-auth-cone { animation: none; }
  .dt-auth-light, .dt-auth-bulb, .dt-auth-flies, .dt-auth-ambient, .dt-auth-switch-track, .dt-auth-switch-knob { transition: none; }
}
`;
