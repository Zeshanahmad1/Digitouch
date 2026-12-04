import type { ComponentType, ReactNode } from "react";

/**
 * Enterprise Page Command Header used across workspace modules.
 * Clean flat surface, sharp left accent rail, clear eyebrow pill, and aligned action slot.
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
        <div className="nb-main">
          {Icon && (
            <span className="nb-icon">
              <Icon size={18} aria-hidden="true" />
            </span>
          )}
          <div className="nb-text">
            <div className="nb-titleline">
              {eyebrow && <span className="nb-eyebrow">{eyebrow}</span>}
              <Heading className="nb-title">{title}</Heading>
            </div>
            {detail && (
              <p className="nb-detail" title={typeof detail === "string" ? detail : undefined}>
                {detail}
              </p>
            )}
          </div>
        </div>
        {action && <div className="nb-actions">{action}</div>}
      </div>
    </header>
  );
}
