import { Wrench } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";

const BANNER =
  "Web app is under maintenance. Please wait for some time. Thank you for your patience.";

/** Full-page "Under Maintenance" screen shown to everyone except the Cloud Administrator. */
export function MaintenancePage({
  note,
  children,
}: {
  note?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mt-screen" role="status" aria-live="polite">
      <div className="mt-card">
        <BrandLogo size={56} radius={14} />
        <span className="mt-icon" aria-hidden="true">
          <Wrench size={26} />
        </span>
        <p className="mt-eyebrow">Digi-Touch Operations</p>
        <h1 className="mt-title">Under maintenance</h1>
        <div className="mt-banner">{BANNER}</div>
        {note ? <p className="mt-note">{note}</p> : null}
        {children}
      </div>
    </div>
  );
}
