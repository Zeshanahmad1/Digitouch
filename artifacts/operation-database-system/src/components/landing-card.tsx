import { Link } from "wouter";
import { LifeBuoy, Radar, ShieldCheck, Ticket } from "lucide-react";
import { LegalNotice, OWNER_NAME } from "@/components/legal";
import { useCompanyName, useGetOrgSettings } from "@/lib/api-client-react";
import { LOGO_FALLBACK_SVG, resolveBrandLogo } from "@/lib/org-branding";

const LANDING_CSS = `
.dt-land-screen { position: fixed; inset: 0; z-index: 0; overflow-x: hidden; overflow-y: auto; display: flex; padding: 2rem 1rem; color: #f4f4f5; font-family: "DM Sans", system-ui, sans-serif;
  background-color: #06080c; background-image: var(--dt-brand-image, none); background-size: var(--dt-brand-size, auto);
  background-position: var(--dt-brand-pos, 0 0); background-repeat: var(--dt-brand-repeat, repeat); }
.dt-land-screen *, .dt-land-screen *::before, .dt-land-screen *::after { box-sizing: border-box; }
.dt-land-col { width: 440px; max-width: 100%; margin: auto; display: flex; flex-direction: column; align-items: center; }
.dt-land-logo { display: block; width: 84px; height: 84px; margin: 0 0 1rem; object-fit: cover; border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, .12); box-shadow: 0 10px 30px -8px rgba(0, 0, 0, .8), 0 0 24px -4px rgba(250, 204, 21, .25); }
.dt-land-legal { margin: 1rem 0 0; text-align: center; font-size: 11px; line-height: 1.5; color: rgba(226, 232, 240, .78); }
.dt-land-legal a, .dt-land-legal button { color: #f8fafc; background: transparent; border: 0; padding: 0; font: inherit; cursor: pointer; }
.dt-land { width: 100%; padding: 1.9rem 1.75rem 1.5rem; text-align: center; background: rgba(24, 24, 27, .82); color: #f4f4f5;
  border: 2px solid rgba(255, 255, 255, .09); border-radius: 18px; -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
  box-shadow: 0 24px 60px -12px rgba(0, 0, 0, .75), 0 0 0 1px rgba(250, 204, 21, .05); }
.dt-land-kicker { margin: 0; font-size: 10px; font-weight: 700; letter-spacing: .22em; text-transform: uppercase; color: #facc15; }
.dt-land-title { margin: .5rem 0 0; font-size: 1.75rem; line-height: 1.15; font-weight: 800; letter-spacing: -.02em; color: #fafafa; }
.dt-land-text { margin: .75rem auto 0; max-width: 34ch; font-size: 13.5px; line-height: 1.6; color: #a1a1aa; }
.dt-land-points { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem; margin: 1.25rem 0 0; padding: 0; list-style: none; text-align: left; }
.dt-land-points li { display: flex; align-items: center; gap: .5rem; padding: .55rem .65rem; font-size: 12px; font-weight: 600; color: #e4e4e7;
  background: rgba(39, 39, 42, .9); border: 2px solid rgba(255, 255, 255, .09); border-radius: 10px; }
.dt-land-points svg { flex: none; color: #facc15; }
.dt-land-actions { display: flex; flex-direction: column; gap: .6rem; margin-top: 1.4rem; }
.dt-land-btn { display: block; padding: .72rem 1rem; font-size: 14px; font-weight: 700; text-align: center; text-decoration: none; border-radius: 10px; border: 2px solid transparent; transition: background .2s ease, border-color .2s ease; }
.dt-land-btn:focus-visible { outline: 2px solid #facc15; outline-offset: 3px; }
.dt-land-btn-primary { background: #facc15; color: #1a1405; border-color: #facc15; box-shadow: 0 6px 18px -6px rgba(250, 204, 21, .55); }
.dt-land-btn-primary:hover { background: #fde047; border-color: #fde047; }
.dt-land-btn-ghost { color: #f4f4f5; background: rgba(39, 39, 42, .9); border: 2px solid rgba(255, 255, 255, .11); }
.dt-land-btn-ghost:hover { background: rgba(63, 63, 70, .95); border-color: rgba(250, 204, 21, .45); }
.dt-land-foot { margin: 1.25rem 0 0; padding-top: 1rem; font-size: 11px; color: #a1a1aa; border-top: 2px solid rgba(255, 255, 255, .1); }
.dt-land-foot b { color: #e4e4e7; font-weight: 600; }
@media (max-width: 420px) { .dt-land { padding: 1.5rem 1.15rem 1.25rem; } .dt-land-points { grid-template-columns: 1fr; } }
`;

/** Landing-page card shown inside <AuthLampScene>: same dark glass look as the Clerk sign-in card. */
export function LandingCard() {
  const companyName = useCompanyName();
  return (
    <section className="dt-land" aria-labelledby="dt-land-title">
      <style>{LANDING_CSS}</style>
      <p className="dt-land-kicker">{companyName} operations</p>
      <h1 className="dt-land-title" id="dt-land-title">Welcome to {companyName} Operations</h1>
      <p className="dt-land-text">
        A secure control room for tickets, support, monitoring, collaboration and meetings.
      </p>
      <ul className="dt-land-points">
        <li><Ticket size={16} aria-hidden="true" />Tickets</li>
        <li><LifeBuoy size={16} aria-hidden="true" />Support</li>
        <li><Radar size={16} aria-hidden="true" />Monitoring</li>
        <li><ShieldCheck size={16} aria-hidden="true" />Secure access</li>
      </ul>
      <div className="dt-land-actions">
        <Link href="/sign-in" className="dt-land-btn dt-land-btn-primary">Sign in</Link>
        <Link href="/sign-up" className="dt-land-btn dt-land-btn-ghost">Create account</Link>
      </div>
      <p className="dt-land-foot">Developed by <b>{OWNER_NAME}</b></p>
    </section>
  );
}

/** Start page: brand backdrop (same as the public portals), no lamp. Sign-in / sign-up keep their own lamp scene. */
export function LandingScreen() {
  const companyName = useCompanyName();
  const { data } = useGetOrgSettings();
  const logoSrc = resolveBrandLogo(data?.logoUrl);
  return (
    <div className="dt-land-screen">
      <div className="dt-land-col">
        <img
          className="dt-land-logo"
          src={logoSrc}
          alt={companyName}
          onError={(e) => {
            if (e.currentTarget.src !== LOGO_FALLBACK_SVG) e.currentTarget.src = LOGO_FALLBACK_SVG;
          }}
        />
        <LandingCard />
        <div className="dt-land-legal"><LegalNotice /></div>
      </div>
    </div>
  );
}
