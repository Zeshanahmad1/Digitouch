import type { ComponentType, ReactNode } from "react";

/**
 * The banner at the top of every module page: a small paper note held to a notice board with a paper clip.
 * One component, so every page looks the same and takes very little height.
 */
export function NoticeBanner({
  title,
  detail,
  eyebrow,
  icon: Icon,
  action,
  level = 2,
}: {
  title: ReactNode;
  detail?: ReactNode;
  eyebrow?: string;
  icon?: ComponentType<{ size?: number; "aria-hidden"?: boolean | "true" | "false" }>;
  action?: ReactNode;
  level?: 1 | 2;
}) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <header className="nb-wrap">
      <div className="nb-card">
        <span className="nb-clip" aria-hidden="true">
          <svg viewBox="0 0 22 58" width="20" height="52" focusable="false">
            <defs>
              <linearGradient id="nb-steel" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#8b95a1" />
                <stop offset=".5" stopColor="#e6eaef" />
                <stop offset="1" stopColor="#7d8793" />
              </linearGradient>
            </defs>
            <path d="M15 17 V43 a6 6 0 0 1 -12 0 V11 a5 5 0 0 1 10 0 V39 a2 2 0 0 1 -4 0 V17" fill="none" stroke="url(#nb-steel)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div className="nb-main">
          {Icon && <span className="nb-icon"><Icon size={18} aria-hidden="true" /></span>}
          <div className="nb-text">
            <div className="nb-titleline">
              <Heading className="nb-title">{title}</Heading>
              {eyebrow && <span className="nb-eyebrow">{eyebrow}</span>}
            </div>
            {detail && <p className="nb-detail" title={typeof detail === "string" ? detail : undefined}>{detail}</p>}
          </div>
        </div>
        {action && <div className="nb-actions">{action}</div>}
      </div>
    </header>
  );
}
