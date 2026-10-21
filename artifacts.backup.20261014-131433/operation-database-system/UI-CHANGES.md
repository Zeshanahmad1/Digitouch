- Refined live notice marquee alignment, increased banner height, and slowed the scroll for easier reading.
# UI replacement — Operation Database System
- `src/index.css` is now the single stylesheet / design system (tokens → Tailwind map → base → shell → components → modules → responsive).
- Removed: `saas-theme.css`, `ui-design-system.css`, `App-fixed.tsx`, ~40 `.bak`/`.backup` files, legacy `dt-*`, `ds-*`, `zl-*` CSS.
- Shell: new sidebar (expanded / collapsed / mobile drawer), header, branding "Operation Database System".
- Removed non-functional search box, decorative ticker and the company-logo-as-avatar; added initials avatar.
- Not changed: backend, API, data flow, email HTML templates (inline styles are required there), `public/legacy/*.html` tools.
