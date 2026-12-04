import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useAuth, useClerk } from "@clerk/react";
import { Loader2 } from "lucide-react";
import { useLocation } from "wouter";
import { useCompanyName } from "@workspace/api-client-react";
import { BrandLogo } from "@/components/brand-logo";
import { MaintenancePage } from "@/components/maintenance-page";
import { usePublicMaintenance } from "@/hooks/use-access-state";
import { useCurrentMemberState } from "@/hooks/use-current-member";
import { apiFetch } from "@/lib/api-fetch";
import NotFound from "@/pages/not-found";

const CustomersCenter = lazy(() => import("@/components/customers-center"));
const OrganizationsCenter = lazy(() => import("@/components/organizations-center"));

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export const isExecViewer = (role: unknown) => role === "ceo" || role === "director";
export const isCloudAdminRole = (role: unknown) => {
  const r = String(role ?? "").toLowerCase();
  return r === "superadmin" || r === "cloud_admin";
};

export function AuthLoading() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background">
      <div className="flex items-center gap-3 text-sm font-bold text-muted-foreground">
        <Loader2 size={18} className="animate-spin text-primary" />
        Loading secure workspace…
      </div>
    </div>
  );
}

/** Cloud Administrator-only pages: everyone else gets a plain 404. */
export function CloudOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  const r = String(member?.role ?? "").toLowerCase();
  return r === "superadmin" || r === "cloud_admin" || r === "super_admin" ? <>{children}</> : <NotFound />;
}

/** Billing & Routing: CEO, NOC agents, admin, Senior Operations Manager and Cloud Administrator. */
export function BillingAccess({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.isAdmin || isExecViewer(member?.role) || member?.role === "member" || member?.role === "finance_manager" ? (
    <>{children}</>
  ) : (
    <NotFound />
  );
}

/** Executive dashboard and CEO Desk: CEO, Director Operations (view only), and Cloud Administrator. */
export function ExecutiveOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isExecViewer(member?.role) || isCloudAdminRole(member?.role) ? <>{children}</> : <NotFound />;
}

/** Direction Center: CEO and Director Operations only. */
export function DirectionOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isExecViewer(member?.role) ? <>{children}</> : <NotFound />;
}

/** Employee self-service routes unavailable to read_only_member accounts. */
export function EmployeeOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.role === "read_only_member" ? <NotFound /> : <>{children}</>;
}

/** Share with CEO is unavailable to read-only members and the CEO themselves. */
export function ShareWithCeoGate({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.role === "read_only_member" || member?.role === "ceo" ? <NotFound /> : <>{children}</>;
}

/** Performance Intelligence: CEO, Director Operations, and HR Manager only. */
export function PerformanceOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isExecViewer(member?.role) || member?.role === "hr_manager" ? <>{children}</> : <NotFound />;
}

/** Finance workspace: Finance Manager, CEO, and Cloud Administrator. */
export function FinanceOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.role === "ceo" || member?.role === "superadmin" || member?.role === "finance_manager" ? (
    <>{children}</>
  ) : (
    <NotFound />
  );
}

/** HR workspace: HR Manager, CEO, and Cloud Administrator. */
export function HrOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.role === "ceo" || member?.role === "superadmin" || member?.role === "hr_manager" ? (
    <>{children}</>
  ) : (
    <NotFound />
  );
}

export function ManagementOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isCloudAdminRole(member?.role) || member?.role === "super_admin" ? <>{children}</> : <NotFound />;
}

/** Staff-only routes must remain unavailable when a URL is typed directly. */
export function StaffOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.isAdmin ? <>{children}</> : <NotFound />;
}

/** NOC Operations is for verified NOC-level members or staff management roles. */
export function NocDeskOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isCloudAdminRole(member?.role) ||
    member?.role === "super_admin" ||
    member?.role === "admin" ||
    member?.role === "member" ||
    Boolean(member?.nocLevel) ? (
    <>{children}</>
  ) : (
    <NotFound />
  );
}

/** Read-only NOC views accessible by executives and NOC desk. */
export function NocViewOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isExecViewer(member?.role) ||
    isCloudAdminRole(member?.role) ||
    member?.role === "super_admin" ||
    member?.role === "admin" ||
    member?.role === "member" ||
    Boolean(member?.nocLevel) ? (
    <>{children}</>
  ) : (
    <NotFound />
  );
}

/** Database Manager and Duplicate Engine are available to verified NOC-level agents, executives, and management. */
export function NocToolsOnly({ children }: { children: ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.isAdmin || member?.role === "member" || isExecViewer(member?.role) ? <>{children}</> : <NotFound />;
}

export function CustomersGate() {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isCloudAdminRole(member?.role) ? (
    <Suspense fallback={<AuthLoading />}>
      <CustomersCenter />
    </Suspense>
  ) : (
    <NotFound />
  );
}

export function OrganizationsGate() {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isCloudAdminRole(member?.role) ? (
    <Suspense fallback={<AuthLoading />}>
      <OrganizationsCenter />
    </Suspense>
  ) : (
    <NotFound />
  );
}

export function MaintenanceGuard({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const status = usePublicMaintenance();
  const { member, isLoading } = useCurrentMemberState();
  if (!status.data?.enabled) return <>{children}</>;
  if (location.startsWith("/sign-in")) return <>{children}</>;
  if (!isLoaded || (isSignedIn && isLoading)) return <AuthLoading />;
  if (isSignedIn && isCloudAdminRole(member?.role)) return <>{children}</>;
  return (
    <MaintenancePage note={status.data.note}>
      {isSignedIn && (
        <button
          type="button"
          className="mt-link"
          onClick={() => {
            void (async () => {
              try {
                await apiFetch("/auth/sign-out-event", { method: "POST", body: JSON.stringify({}) });
              } catch {
                /* Clerk sign-out must complete even if audit endpoint fails */
              }
              await signOut({ redirectUrl: basePath || "/" });
            })();
          }}
        >
          Sign out
        </button>
      )}
    </MaintenancePage>
  );
}

export function AccountGuard({ children }: { children: ReactNode }) {
  const { isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const { member } = useCurrentMemberState();
  const companyName = useCompanyName();
  const blocked = Boolean(
    isSignedIn && member && member.role !== "superadmin" && ["suspended", "disabled"].includes(member.status ?? ""),
  );
  const [accessBlocked, setAccessBlocked] = useState(false);

  useEffect(() => {
    const on = () => setAccessBlocked(true);
    window.addEventListener("ops-access-blocked", on);
    return () => window.removeEventListener("ops-access-blocked", on);
  }, []);

  if (isSignedIn && accessBlocked) {
    return (
      <div className="mt-screen" role="alert">
        <div className="mt-card">
          <BrandLogo size={56} radius={14} />
          <p className="mt-eyebrow">{companyName} Operations</p>
          <h1 className="mt-title">Access Blocked</h1>
          <div className="mt-banner">
            Your access to this workspace has been blocked by the Cloud Administrator. If you think this is a mistake,
            please contact them.
          </div>
          <button
            type="button"
            className="mt-link"
            onClick={() => {
              void (async () => {
                try {
                  await apiFetch("/auth/sign-out-event", { method: "POST", body: JSON.stringify({}) });
                } catch {
                  /* ignore */
                }
                await signOut({ redirectUrl: basePath || "/" });
              })();
            }}
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (!blocked) return <>{children}</>;

  return (
    <div className="mt-screen" role="alert">
      <div className="mt-card">
        <BrandLogo size={56} radius={14} />
        <p className="mt-eyebrow">{companyName} Operations</p>
        <h1 className="mt-title">Account {member?.status}</h1>
        <div className="mt-banner">
          Your account is currently {member?.status}. Please contact the Cloud Administrator or your Super Admin to
          restore access.
        </div>
        <button
          type="button"
          className="mt-link"
          onClick={() => {
            void (async () => {
              try {
                await apiFetch("/auth/sign-out-event", { method: "POST", body: JSON.stringify({}) });
              } catch {
                /* ignore */
              }
              await signOut({ redirectUrl: basePath || "/" });
            })();
          }}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
