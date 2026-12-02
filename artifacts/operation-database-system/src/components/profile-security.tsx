import { ShieldCheck } from "lucide-react";

export function ProfileSecurity({ profile }: { profile?: any }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 space-y-2 text-xs">
      <div className="flex items-center gap-2 font-bold text-sm text-foreground">
        <ShieldCheck size={15} className="text-primary" /> Security & Session Summary
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-muted-foreground">
        <div>
          Role: <strong className="text-foreground">{profile?.role || "member"}</strong>
        </div>
        <div>
          Level: <strong className="text-foreground">L{profile?.level ?? 1}</strong>
        </div>
        <div>
          2FA Policy: <strong className="text-foreground">{profile?.twoFactorEnabled ? "Enabled" : "Managed in Security tab"}</strong>
        </div>
        <div>
          Last sign-in: <strong className="text-foreground">{profile?.lastSeenAt ? new Date(profile.lastSeenAt).toLocaleString() : "Active now"}</strong>
        </div>
      </div>
    </div>
  );
}
