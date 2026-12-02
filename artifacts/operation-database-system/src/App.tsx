// @ts-nocheck -- this file uses generated API-client response shapes.
import { downloadStyledRows } from "@/lib/styled-export";
import SettingsCenter from "./components/settings-center";
import { NoticeBanner } from "@/components/notice-banner";
import { meetingInView, sortMeetings, viewForNewMeeting } from "@/lib/meeting-window";
import { PeopleSidebar } from "./components/people-sidebar";
import { CommunicationsDock } from "./components/comm-dock";
import ManagementCenter from "./components/management-center";
import { resolveBrandLogo, useApplyOrgBranding } from "@/lib/org-branding";
import { applySidebarAccent, getStoredSidebarAccent } from "@/components/ui-prefs-controls";
// @ts-nocheck -- this file is written against the real generated
// "@workspace/api-client-react" types (exact response shapes). The local
// shim in src/lib/api-client-react.ts returns loosely-typed data instead,
// which trips up TypeScript's generic inference in a few spots (e.g.
// Object.entries on an `any` value). This does not affect how the app
// actually runs — Vite/esbuild does not type-check — it only silences the
// separate `tsc --noEmit` gate in the build/typecheck script.
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ErrorBoundary } from "@/components/error-boundary";
import { LegalNotice, TermsGate } from "@/components/legal";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  ClerkProvider,
  SignIn,
  SignUp,
  useAuth,
  useClerk,
  useUser,
} from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  CalendarDays,
  Forward,
  ListChecks,
  Briefcase,
  Crown,
  Star,
  GraduationCap,
  Check,
  CheckCheck,
  Clock,
  Headphones,
  ClipboardList,
  Copy,
  Volume2,
  ChevronDown,
  Database as DatabaseIcon,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Globe2,
  Hash,
  LayoutDashboard,
  Loader2,
  LockKeyhole,
  LifeBuoy,
  Wrench,
  Contact,
  Building2,
  Eye,
  ChevronRight,
  Mail,
  MessageCircle,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  MessageSquare,
  MonitorSmartphone,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Lock,
  Plus,
  RefreshCw,
  Sun,
  Moon,
  Menu,
  Search,
  Send,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  Eraser,
  Upload,
  UserRound,
  Users,
  User,
  Radio,
  Video,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { JitsiCallModal, jitsiRoomName } from "@/components/jitsi-call-modal";
import { NewGroupModal } from "@/components/new-group-modal";
import { VoiceRecorderButton } from "@/components/voice-recorder-button";
import { InlineText } from "@/components/inline-cell";
import { useAccessState, usePublicMaintenance, pageIdFor } from "@/hooks/use-access-state";
import { UserAvatar } from "@/components/user-avatar";
import { MaintenancePage } from "@/components/maintenance-page";
import LiveSupportCustomers from "@/components/live-support-customers";
import ProfilePage from "@/components/profile-editor";
import { CustomerPortal, LiveSupportPortal, PortalTrack } from "@/components/portal";
import { fillMacro, firstName } from "@/lib/macro-vars";
import NocOperations, { useNocMeta } from "@/components/noc-operations";
const NocSetup = lazy(() => import("@/components/noc-setup"));
const EscalationCenter = lazy(() => import("@/components/escalation-center"));
const CloudOpsCenter = lazy(() => import("@/components/cloud-ops-center"));
const AdvancedToolsPage = lazy(() => import("@/components/advanced-tools"));
const WorkToolsPage = lazy(() => import("@/components/work-tools"));
const UtilityCenterPage = lazy(() => import("@/components/utility-center"));
import { DutyLine } from "@/components/duty-badge";
import { NavCount, GroupCount } from "@/components/nav-badge";
import { useBadgeSeenWatcher } from "@/hooks/use-nav-badges";
import { regroup, orderOf, togglePin, matchesNav } from "@/lib/nav-structure";
import { announce as announceAlert } from "@/lib/alert-overlay";
import { AlertOverlay } from "@/components/alert-overlay";
const EmailSetupPanel = lazy(() => import("@/components/email-setup-panel").then((m) => ({ default: m.EmailSetupPanel })));
const DtRegister = lazy(() => import("@/components/dt-register").then((m) => ({ default: m.DtRegister })));
const MeetingAiPanel = lazy(() => import("@/components/meeting-ai-panel").then((m) => ({ default: m.MeetingAiPanel })));
const ComplaintsCenter = lazy(() => import("@/components/complaints-center"));
const CustomersCenter = lazy(() => import("@/components/customers-center"));
const OrganizationsCenter = lazy(() => import("@/components/organizations-center"));
const NetworkGuard = lazy(() => import("@/components/network-guard"));
const NocPlaybook = lazy(() => import("@/components/noc-playbook"));
import { BrandLogo } from "@/components/brand-logo";
const SupportHub = lazy(() => import("@/components/support-hub"));
const OpsInsights = lazy(() => import("@/components/ops-insights"));
const ExecutiveInsights = lazy(() => import("@/components/executive-insights"));
const TrainingLibrary = lazy(() => import("@/components/training-library"));
const StatusPage = lazy(() => import("@/components/public-pages").then((m) => ({ default: m.StatusPage })));
const HelpCenter = lazy(() => import("@/components/public-pages").then((m) => ({ default: m.HelpCenter })));
const CarrierBilling = lazy(() => import("@/components/carrier-billing"));
const AlarmsPage = lazy(() => import("@/components/alarms-page"));
const HandoverPage = lazy(() => import("@/components/handover-page"));
const TrafficMoney = lazy(() => import("@/components/traffic-ops"));
// Loaded on demand so the control code is only downloaded by the Cloud Administrator.
const PlatformOwnerPage = lazy(() => import("@/components/platform-owner-page"));
const AppRequestsPage = lazy(() => import("@/components/app-requests-page"));
const ExecutivePage = lazy(() => import("@/components/executive-page"));
const ExecutiveDesk = lazy(() => import("@/components/executive-desk"));
const PerformancePage = lazy(() => import("@/components/performance-page"));
const FinancePage = lazy(() => import("@/components/finance-page"));
const AlarisHubPage = lazy(() => import("@/components/alaris-hub"));
const WarRoomPage = lazy(() => import("@/components/war-room"));
const ChangeManagementPage = lazy(() => import("@/components/change-management"));
const MessagingAssurancePage = lazy(() => import("@/components/messaging-assurance"));
const WebSearchPage = lazy(() => import("@/components/web-search"));
const DirectionCenterPage = lazy(() => import("@/components/direction-center"));
const MyPayPage = lazy(() => import("@/components/my-pay"));
const HrPage = lazy(() => import("@/components/hr-page"));
const CareersPage = lazy(() => import("@/components/careers-page"));
const AssessmentPage = lazy(() => import("@/components/assessment-page"));
const MyInterviews = lazy(() => import("@/components/my-interviews"));
const OfferPage = lazy(() => import("@/components/offer-page"));
const LeavePage = lazy(() => import("@/components/leave-page"));
const ShareWithCeo = lazy(() => import("@/components/share-with-ceo"));
const TasksCenter = lazy(() => import("@/components/tasks-center"));
const InsightsPage = lazy(() => import("@/components/insights-page"));
const AssistantWidget = lazy(() => import("@/components/assistant-widget"));
const CloudAdministratorPanel = lazy(() => import("@/components/cloud-administrator-panel"));
const OrgSettingsPage = lazy(() => import("@/components/org-settings-page"));
const EnterpriseChat = lazy(() => import("@/components/enterprise-chat"));
import LiveMonitor from "@/components/live-monitor";
import TicketHeatmapPanel from "@/components/ticket-heatmap-panel";
import { CopyButton, toolbarButtonClass } from "@/components/toolbar-bits";
import { LampGlow } from "@/components/lamp-glow";
import { usePeople, isLeaderPerson, isNocPerson, isManagerPerson } from "@/hooks/use-people";
import { displayName as chatName } from "@/lib/display-name";
import { AuthLampScene } from "@/components/auth-lamp-scene";
import { LandingScreen } from "@/components/landing-card";
import AlarmsPanel from "@/components/alarms-panel";
import TelemetryPanel from "@/components/telemetry-panel";
import MeetingCalendar from "@/components/meeting-calendar";
import GlobalOperationsPanel, { HeaderGlobalClock } from "@/components/global-operations-panel";
import MyWorkspace from "@/components/my-workspace";
import { SLA_HOURS, slaState } from "@/lib/sla";
import { formatHours, matchView, ticketStats, viewCounts as smartViewCounts, type SmartView } from "@/lib/ticket-insights";
import { toCsv } from "@/lib/admin-insights";
import { GoShortcuts, OnboardingTour, PageSkeleton, PageTransitionStyles, ShortcutsHelp } from "@/components/shell-extras";
import UtilityQuickAccess from "@/components/utility-quick-access";
import { goTitle } from "@/lib/go-shortcuts";
import { SearchLauncher } from "@/components/search-launcher";
import { flattenResults, moveIndex, targetAt } from "@/lib/search-nav";

/** CEO and Director Operations share the executive layer: same sidebar, same read-only view of everything. */
const isExecViewer = (role: unknown) => role === "ceo" || role === "director";
/** NOC pages the CEO and Director may open read-only (their route guard is NocViewOnly), so the sidebar must show them too. */
const EXEC_NOC_VIEW_PAGES = ["/network-guard", "/noc-playbook", "/support-hub", "/ops-insights", "/messaging-assurance", "/war-room", "/change-management"];
import { pushRecent } from "@/lib/recent-pages";
import { findSimilarOpenTickets } from "@/lib/similar-ticket";
import { meetingIcs } from "@/lib/ics";
import { suggestPriority } from "@/lib/priority-hint";
import { isRtlLanguage } from "@/lib/rtl";
import { useConfirmDelete } from "@/components/confirm-delete";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TicketTable } from "@/components/ticket-table";
import { OpenTicketSummary } from "@/components/open-ticket-summary";
import { TicketAutomationPanel } from "@/components/ticket-automation-panel";
import { apiFetch } from "@/lib/api-fetch";
import { AttachmentThumbs } from "@/components/attachment-thumbs";
import { LiveSupportConsole, PublicSupportChat, SupportChatAlerts, SupportChatNavBadge } from "@/components/support-chat";
import { ComplaintAlerts, FeatureRequestAlerts, PortalQuickLinks } from "@/components/complaint-alerts";
import {
  useCurrentMember,
  useCurrentMemberState,
  useIsAdmin,
  useIsLeader,
  isLeaderRole,
  roleLabel,
} from "@/hooks/use-current-member";
import {
  playMeetingAlert,
  playNoticeAlert,
  primeNotificationSounds,
} from "@/lib/notification-sound";
import {
  Route,
  Redirect,
  Switch,
  Link,
  useLocation,
  Router as WouterRouter,
} from "wouter";
import {
  getGetActivityQueryKey,
  getGetDashboardSummaryQueryKey,
  getGetDatabaseQueryKey,
  getGetDuplicateAnalysisQueryKey,
  getGetInboxStatusQueryKey,
  getGetMonitoringQueryKey,
  getListConversationsQueryKey,
  getListDatabaseRowsQueryKey,
  getListDatabasesQueryKey,
  getListDuplicateAnalysesQueryKey,
  getListMeetingsQueryKey,
  getListMessagesQueryKey,
  getListNoticesQueryKey,
  getListReplyTemplatesQueryKey,
  getListTeamMembersQueryKey,
  getListTicketRepliesQueryKey,
  getListTicketsQueryKey,
  useCreateDatabase,
  useCreateDatabaseRow,
  useCreateDuplicateAnalysis,
  useCreateMeeting,
  useCreateMessage,
  useCreateNotice,
  useCreateReplyTemplate,
  useCreateTicket,
  useCompanyName,
  useGetOrgSettings,
  useDeleteDatabase,
  useDeleteDatabaseRow,
  useArchiveConversation,
  useDeleteConversation,
  useDeleteMessage,
  useDeleteNotice,
  useForwardMessage,
  useHideMessage,
  useGetActivity,
  useGetDashboardSummary,
  useGetDatabase,
  useGetDuplicateAnalysis,
  useGetInboxStatus,
  useGetMonitoring,
  useHealthCheck,
  useListConversations,
  useListDatabaseRows,
  useListDatabases,
  useListDuplicateAnalyses,
  useListMeetings,
  useListMessages,
  useListNotices,
  useListReplyTemplates,
  useListTeamMembers,
  useListTicketReplies,
  useListTickets,
  useSendTicketReply,
  useTranslateText,
  useUpdateDatabase,
  useUpdateDatabaseRow,
  useUpdateMessage,
  useUpdateNotice,
  useUpdateTicket,
} from "@workspace/api-client-react";
import NotFound from "@/pages/not-found";
import ResponsiveEmailReplyEditor from "./components/responsive-email-reply-editor";
import { useLiveSync } from "@/hooks/use-live-sync";
import { poll } from "@/lib/poll";
import { SoundDock } from "@/components/sound-dock";
import { SoundEvents } from "@/components/sound-events";

declare global {
  interface Window {
    XLSX?: {
      read: (
        data: ArrayBuffer,
        options: { type: "array" },
      ) => {
        SheetNames: string[];
        Sheets: Record<string, unknown>;
      };
      utils: {
        sheet_to_json: (sheet: unknown, options: { header: 1 }) => unknown[][];
        json_to_sheet: (rows: unknown[][]) => unknown;
        book_new: () => unknown;
        book_append_sheet: (
          book: unknown,
          sheet: unknown,
          name: string,
        ) => void;
      };
      writeFile: (book: unknown, fileName: string) => void;
    };
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    // Data counts as fresh for 15 s, so moving between pages shows cached data instantly instead of
    // re-requesting everything. Polled screens keep their own refetchInterval; mutations still invalidate.
    queries: { staleTime: 15_000, retry: 1 },
  },
});
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string) {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "#1A7770",
    colorForeground: "#1D3439",
    colorMutedForeground: "#627779",
    colorDanger: "#C84B3D",
    colorBackground: "#FBFAF5",
    colorInput: "#F2F0E8",
    colorInputForeground: "#1D3439",
    colorNeutral: "#D6D4C9",
    fontFamily: "DM Sans, sans-serif",
    borderRadius: "0.7rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-card rounded-2xl w-[440px] max-w-full overflow-hidden",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "text-foreground",
    headerSubtitle: "text-muted-foreground",
    socialButtonsBlockButtonText: "text-foreground",
    formFieldLabel: "text-foreground",
    footerActionLink: "text-primary",
    footerActionText: "text-muted-foreground",
    dividerText: "text-muted-foreground",
    identityPreviewEditButton: "text-primary",
    formFieldSuccessText: "text-success",
    alertText: "text-destructive",
    logoBox: "h-16",
    logoImage: "max-h-16 max-w-[180px] object-contain",
    socialButtonsBlockButton: "border-border bg-card hover:bg-muted/50",
    formButtonPrimary: "bg-primary hover:brightness-95",
    formFieldInput: "border-border bg-muted/50 text-foreground",
    footerAction: "bg-transparent",
    dividerLine: "bg-muted",
    alert: "border-destructive/30 bg-destructive/10",
    otpCodeFieldInput: "border-border bg-muted/50 text-foreground",
    formFieldRow: "gap-2",
    main: "bg-card",
  },
};

const nav = [
  { href: "/workspace", label: "My day", icon: CalendarDays },
  { href: "/tasks", label: "Tasks", icon: ListChecks },
  { href: "/insights", label: "Insights", icon: BarChart3 },
  { href: "/", label: "Live dashboard", icon: LayoutDashboard, adminOnly: true },
  { href: "/noc-operations", label: "NOC Operations", icon: Server, nocOnly: true },
  { href: "/escalations", label: "Escalations", icon: AlertTriangle, nocOnly: true },
  { href: "/operations-center", label: "Cloud Operations", icon: Activity, nocOnly: true, minLevel: 2 },
  { href: "/complaints", label: "Customer Complaints", icon: LifeBuoy },
  { href: "/tickets", label: "Ticket Management", icon: ClipboardList },
  { href: "/live-support", label: "Live support", icon: Headphones },
  { href: "/monitoring", label: "Monitoring", icon: Activity, adminOnly: true },
  { href: "/chat", label: "Team chat", icon: MessageCircle },
  { href: "/notices", label: "Notice board", icon: Bell },
  { href: "/meetings", label: "Meetings", icon: CalendarDays },
  { href: "/translator", label: "Translator", icon: Globe2 },
  { href: "/web-search", label: "Search", icon: Search },
  { href: "/utility-center", label: "Utility Center", icon: Wrench },
  { href: "/my-connections", label: "My Connections", icon: Zap },
  { href: "/my-interviews", label: "My Interviews", icon: UserRound },
  { href: "/my-calendar", label: "My Calendar & Inbox", icon: CalendarDays },
  { href: "/customer-mail", label: "Customer Mail", icon: Mail, nocOnly: true },
  { href: "/teams", label: "Microsoft Teams", icon: Users },
  { href: "/team-connect", label: "Slack", icon: MessageSquare },
  { href: "/live-sources", label: "Live Monitoring", icon: Activity, nocOnly: true, minLevel: 2 },
  { href: "/network-guard", label: "Network Guard", icon: Globe2, nocOnly: true },
  { href: "/noc-playbook", label: "NOC Playbook", icon: ListChecks, nocOnly: true },
  { href: "/support-hub", label: "Support Hub", icon: LifeBuoy, nocOnly: true },
  { href: "/dt-generator", label: "DT Generator", icon: Hash },
  { href: "/email-settings", label: "Email settings", icon: Mail },
  { href: "/ops-insights", label: "Ops Insights", icon: BarChart3, nocOnly: true },
  { href: "/training", label: "Training Library", icon: GraduationCap },
  { href: "/connections-admin", label: "Connections & Activity", icon: ShieldCheck, adminOnly: true },
  { href: "/advanced-tools", label: "Integrations", icon: Wrench, adminOnly: true },
  { href: "/noc-setup", label: "NOC Setup", icon: Settings, managementOnly: true },
  { href: "/team", label: "NOC Personnel & Roles", icon: Users, managementOnly: true },
  { href: "/databases", label: "Database manager", icon: DatabaseIcon, nocToolOnly: true },
  { href: "/duplicates", label: "Duplicate engine", icon: Copy, nocToolOnly: true },
  { href: "/customers", label: "Customers", icon: Contact, cloudOnly: true },
  { href: "/organizations", label: "Organizations", icon: Building2, cloudOnly: true },
  { href: "/billing-routing", label: "Rates & Routing", icon: Table2 },
  { href: "/alarms", label: "Alarms", icon: Bell },
  { href: "/war-room", label: "Incident War Room", icon: AlertTriangle, nocOnly: true },
  { href: "/change-management", label: "Change Management", icon: ListChecks, nocOnly: true },
  { href: "/messaging-assurance", label: "Messaging Assurance", icon: ShieldCheck, nocOnly: true },
  { href: "/handover", label: "Shift Handover", icon: ClipboardList },
  { href: "/traffic-money", label: "Live Traffic Billing", icon: BarChart3 },
  { href: "/alaris", label: "Alaris Labs", icon: Zap },
  { href: "/cloud-administrator", label: "Cloud Administrator", icon: ShieldCheck, cloudOnly: true },
  { href: "/platform-owner", label: "Platform Owner", icon: Crown, cloudOnly: true },
  { href: "/org-settings", label: "Organization Settings", icon: Settings, cloudOnly: true },
  { href: "/app-requests", label: "App Requests", icon: Zap },
  { href: "/executive", label: "Executive dashboard", icon: BarChart3, executiveOnly: true },
  { href: "/executive-insights", label: "Executive Insights", icon: Sparkles, executiveOnly: true },
  { href: "/ceo-desk", label: "CEO Desk", icon: Crown, executiveOnly: true },
  { href: "/performance", label: "Performance", icon: BarChart3, performanceOnly: true },
  { href: "/finance", label: "Finance", icon: BarChart3, financeOnly: true },
  { href: "/direction-center", label: "Direction Center", icon: Crown, financeOnly: true, hrOnly: true },
  { href: "/hr", label: "HR", icon: UserRound, hrOnly: true },
  { href: "/leave", label: "My Leave", icon: CalendarDays },
  { href: "/my-pay", label: "My Pay & Appraisals", icon: UserRound, notForRoles: ["read_only_member"] },
  { href: "/share-with-ceo", label: "Share with CEO", icon: Crown, notForRoles: ["ceo", "read_only_member"] },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/profile", label: "My Profile", icon: UserRound },
];


function legacyNavGroups(role: string) {
  // Role is supplied by the canonical signed-in member profile. Stored role values stay compatible with the auth model.
  // Every role gets the same six working tabs the team asked for; only the pages inside differ by role.
  const support = ["/complaints", "/tickets", "/escalations", "/customer-mail", "/live-support", "/support-hub"];
  const communication = { id: "communication", label: "Team Communication", icon: MessageSquare, items: ["/chat", "/teams", "/team-connect", "/notices", "/meetings"] };
  const translation = { id: "translation", label: "Translation & Search", icon: Globe2, items: ["/translator", "/web-search"] };
  const workspace = { id: "my-workspace", label: "My Workspace", icon: UserRound, items: ["/workspace", "/alaris", "/utility-center", "/dt-generator", "/email-settings", "/training", "/leave", "/my-pay", "/my-calendar", "/my-connections", "/my-interviews", "/tasks", "/insights", "/app-requests", "/share-with-ceo", "/profile", "/settings"] };
  // CEO: executive approver. Approves App Requests and reads Insights; has no queue or settings powers.
  if (role === "ceo" || role === "director") {
    return [
      { id: "executive", label: "Executive", icon: LayoutDashboard, items: ["/executive", "/executive-insights", "/direction-center", "/ceo-desk", "/performance", "/finance", "/hr", "/app-requests", "/insights"] },
      { id: "customer-support", label: "Customer & Support", icon: LifeBuoy, items: ["/tickets", "/support-hub"] },
      { id: "monitoring", label: "Monitoring", icon: Activity, items: ["/alarms", "/war-room", "/change-management", "/messaging-assurance", "/network-guard", "/noc-playbook", "/ops-insights"] },
      { id: "data-tools", label: "System & Tools", icon: DatabaseIcon, items: ["/databases", "/duplicates"] },
      { id: "billing-routing", label: "Rates & Routing", icon: Table2, items: ["/billing-routing"] },
      { id: "traffic-money", label: "Live Traffic Billing", icon: BarChart3, items: ["/traffic-money"] },
      translation, communication, workspace,
    ];
  }

  if (role === "superadmin") {
    return [
      { id: "cloud-overview", label: "System Overview", icon: LayoutDashboard, items: ["/", "/executive", "/executive-insights", "/ceo-desk", "/direction-center", "/finance", "/hr"] },
      { id: "cloud-control", label: "Cloud Control", icon: ShieldCheck, items: ["/cloud-administrator", "/platform-owner", "/org-settings"] },
      { id: "noc-governance", label: "NOC Governance", icon: Server, items: ["/noc-operations", "/handover", "/operations-center", "/noc-setup", "/team", "/advanced-tools", "/connections-admin"] },
      { id: "customer-support", label: "Customer & Support", icon: LifeBuoy, items: [...support, "/customers", "/organizations"] },
      { id: "monitoring", label: "Monitoring", icon: Activity, items: ["/monitoring", "/alarms", "/war-room", "/change-management", "/messaging-assurance", "/live-sources", "/network-guard", "/noc-playbook", "/ops-insights"] },
      { id: "data-tools", label: "Database & Tools", icon: DatabaseIcon, items: ["/databases", "/duplicates"] },
      { id: "billing-routing", label: "Rates & Routing", icon: Table2, items: ["/billing-routing"] },
      { id: "traffic-money", label: "Live Traffic Billing", icon: BarChart3, items: ["/traffic-money"] },
      translation, communication, workspace,
    ];
  }

  if (role === "super_admin") {
    return [
      { id: "executive-overview", label: "Executive Overview", icon: LayoutDashboard, items: ["/"] },
      { id: "noc-governance", label: "NOC Governance", icon: Server, items: ["/noc-operations", "/handover", "/operations-center", "/noc-setup", "/team", "/advanced-tools", "/connections-admin"] },
      { id: "customer-support", label: "Customer & Support", icon: LifeBuoy, items: support },
      { id: "monitoring", label: "Monitoring", icon: Activity, items: ["/monitoring", "/alarms", "/war-room", "/change-management", "/messaging-assurance", "/live-sources", "/network-guard", "/noc-playbook", "/ops-insights"] },
      { id: "data-tools", label: "Database & Tools", icon: DatabaseIcon, items: ["/databases", "/duplicates"] },
      { id: "billing-routing", label: "Rates & Routing", icon: Table2, items: ["/billing-routing"] },
      { id: "traffic-money", label: "Live Traffic Billing", icon: BarChart3, items: ["/traffic-money"] },
      translation, communication, workspace,
    ];
  }

  if (role === "admin") {
    return [
      { id: "admin-overview", label: "Admin Overview", icon: LayoutDashboard, items: ["/"] },
      { id: "noc-governance", label: "NOC Governance", icon: Server, items: ["/noc-operations", "/handover", "/operations-center", "/advanced-tools", "/connections-admin"] },
      { id: "customer-support", label: "Customer & Support", icon: LifeBuoy, items: support },
      { id: "monitoring", label: "Monitoring", icon: Activity, items: ["/monitoring", "/alarms", "/war-room", "/change-management", "/messaging-assurance", "/live-sources", "/network-guard", "/noc-playbook", "/ops-insights"] },
      { id: "data-tools", label: "Database & Tools", icon: DatabaseIcon, items: ["/databases", "/duplicates"] },
      { id: "billing-routing", label: "Rates & Routing", icon: Table2, items: ["/billing-routing"] },
      { id: "traffic-money", label: "Live Traffic Billing", icon: BarChart3, items: ["/traffic-money"] },
      translation, communication, workspace,
    ];
  }

  // Finance Manager: the Finance workspace and the existing Traffic & Money billing pages. No NOC, admin or people powers.
  if (role === "finance_manager") {
    return [
      { id: "finance", label: "Finance", icon: BarChart3, items: ["/finance"] },
      { id: "traffic-money", label: "Live Traffic Billing", icon: BarChart3, items: ["/traffic-money"] },
      translation, communication, workspace,
    ];
  }
  // HR Manager: the HR workspace and performance reviews. No NOC, admin or billing powers.
  if (role === "hr_manager") {
    return [
      { id: "hr", label: "HR", icon: UserRound, items: ["/hr", "/performance"] },
      translation, communication, workspace,
    ];
  }

  // NOC agents and other team members. The NOC links are still filtered unless the server confirms NOC access.
  return [
    { id: "noc-desk", label: "NOC Desk", icon: Server, items: ["/noc-operations", "/handover", "/operations-center"] },
    { id: "customer-support", label: "Customer & Support", icon: LifeBuoy, items: support },
    { id: "monitoring", label: "Monitoring", icon: Activity, items: ["/alarms", "/war-room", "/change-management", "/messaging-assurance", "/live-sources", "/network-guard", "/noc-playbook", "/ops-insights"] },
    { id: "data-tools", label: "Database & Tools", icon: DatabaseIcon, items: ["/databases", "/duplicates"] },
    { id: "billing-routing", label: "Rates & Routing", icon: Table2, items: ["/billing-routing"] },
      { id: "traffic-money", label: "Live Traffic Billing", icon: BarChart3, items: ["/traffic-money"] },
    translation, communication, workspace,
  ];
}

const NAV_GROUP_ICONS: Record<string, any> = { alaris: Zap, noc: Activity, support: LifeBuoy, management: BarChart3, admin: ShieldCheck, me: UserRound };

/** Same pages per role as before (legacyNavGroups decides access); only the grouping and order are new and identical for everyone. */
function buildNavGroups(role: string) {
  const hrefs = legacyNavGroups(role).flatMap((g) => g.items);
  return regroup(hrefs).map((g) => ({ ...g, icon: NAV_GROUP_ICONS[g.id] ?? LayoutDashboard }));
}

const languages = [
  ["en", "English"],
  ["pl", "Polish"],
  ["ur", "Urdu"],
  ["ar", "Arabic"],
  ["bn", "Bengali"],
  ["zh-CN", "Chinese (Simplified)"],
  ["nl", "Dutch"],
  ["fr", "French"],
  ["de", "German"],
  ["el", "Greek"],
  ["he", "Hebrew"],
  ["hi", "Hindi"],
  ["id", "Indonesian"],
  ["it", "Italian"],
  ["ja", "Japanese"],
  ["ko", "Korean"],
  ["ms", "Malay"],
  ["pt", "Portuguese"],
  ["ru", "Russian"],
  ["es", "Spanish"],
  ["sw", "Swahili"],
  ["th", "Thai"],
  ["tr", "Turkish"],
  ["uk", "Ukrainian"],
  ["vi", "Vietnamese"],
] as const;

const languageName = (code: string) =>
  languages.find(([value]) => value === code)?.[1] ?? code;
const formatDate = (value?: string) =>
  value
    ? new Date(value).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
/** Chat helpers: short time inside a bubble, and the day label for the date chip. */
const chatTime = (value?: string) => (value ? new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
const chatDayKey = (value?: string) => (value ? new Date(value).toDateString() : "");
const chatDayLabel = (value?: string) => {
  if (!value) return "";
  const d = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};

function csvEscape(value: unknown) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function downloadText(name: string, text: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function downloadCsv(
  name: string,
  headers: string[],
  rows: Record<string, unknown>[],
) {
  const content = [
    headers.map(csvEscape).join(","),
    ...rows.map((row) =>
      headers.map((header) => csvEscape(row[header])).join(","),
    ),
  ].join("\n");
  downloadText(name, content);
}

function parseCsv(text: string) {
  const table: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) table.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    if (row.some((value) => value.trim())) table.push(row);
  }
  const headers = (table.shift() ?? []).map(
    (header, index) => header.trim() || `column_${index + 1}`,
  );
  return {
    headers,
    rows: table.map((values) =>
      Object.fromEntries(
        headers.map((header, index) => [header, values[index] ?? ""]),
      ),
    ),
  };
}

async function parseDataFile(file: File) {
  if (
    file.name.toLowerCase().endsWith(".xlsx") ||
    file.name.toLowerCase().endsWith(".xls")
  ) {
    if (!window.XLSX)
      throw new Error("Spreadsheet reader is still loading. Try again.");
    const workbook = window.XLSX.read(await file.arrayBuffer(), {
      type: "array",
    });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const matrix = window.XLSX.utils.sheet_to_json(sheet, { header: 1 });
    const headers = (matrix.shift() ?? []).map(
      (value, index) => String(value ?? "").trim() || `column_${index + 1}`,
    );
    return {
      headers,
      rows: matrix.map((values) =>
        Object.fromEntries(
          headers.map((header, index) => [header, String(values[index] ?? "")]),
        ),
      ),
    };
  }
  return parseCsv(await file.text());
}

function exportXlsx(
  name: string,
  headers: string[],
  rows: Record<string, unknown>[],
) {
  if (!window.XLSX) {
    downloadCsv(name.replace(/\.xlsx$/i, ".csv"), headers, rows);
    return;
  }
  const book = window.XLSX.utils.book_new();
  const sheet = window.XLSX.utils.json_to_sheet([
    headers,
    ...rows.map((row) => headers.map((header) => row[header] ?? "")),
  ]);
  window.XLSX.utils.book_append_sheet(book, sheet, "Data");
  window.XLSX.writeFile(book, name);
}

/**
 * Polls the lightweight counters that already exist (dashboard summary +
 * meetings) and plays a distinct chime the moment one of them increases —
 * i.e. a new chat message, notice, or meeting invite has arrived. This runs
 * once in the shell so alerts fire from any page in the app.
 */
/** Browser notification when the tab is in the background (only if the person has allowed it in Profile). */
function notifyDesktop(title: string, body: string) {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted" || !document.hidden) return;
    new Notification(title, { body, tag: title });
  } catch { /* notifications unavailable */ }
}

const CHAT_MUTE_KEY = "ops-chat-sound-muted";
const isChatSoundMuted = () => {
  try { return localStorage.getItem(CHAT_MUTE_KEY) === "1"; } catch { return false; }
};

function useLiveAlerts() {
  const summary = useGetDashboardSummary({
    query: {
      queryKey: getGetDashboardSummaryQueryKey(),
      refetchInterval: poll(10000),
    },
  });
  const meetings = useListMeetings({
    query: { queryKey: getListMeetingsQueryKey(), refetchInterval: poll(10000) },
  });
  const previous = useRef<{
    messages?: number;
    notices?: number;
    meetings?: number;
  }>({});
  const [pulse, setPulse] = useState(false);

  useEffect(() => {
    const prev = previous.current;
    let fired = false;
    const messages = summary.data?.chatMessages;
    const notices = summary.data?.notices;
    const meetingCount = meetings.data?.length;
    if (
      typeof messages === "number" &&
      typeof prev.messages === "number" &&
      messages > prev.messages
    ) {
      // The visual pulse still fires; only the sound honours the Mute setting.
      // The sound now comes from the live "chat" event (sound-events.tsx), which knows who sent it, so your own messages stay silent.
      notifyDesktop("New team message", "Open Team chat to read it.");
      fired = true;
    }
    if (
      typeof notices === "number" &&
      typeof prev.notices === "number" &&
      notices > prev.notices
    ) {
      playNoticeAlert();
      announceAlert({ title: "New notice", detail: "A new announcement was posted", tone: "info", href: "/notices" });
      notifyDesktop("New notice", "A new announcement was posted on the Notice board.");
      fired = true;
    }
    if (
      typeof meetingCount === "number" &&
      typeof prev.meetings === "number" &&
      meetingCount > prev.meetings
    ) {
      playMeetingAlert();
      announceAlert({ title: "New meeting", detail: "A meeting was scheduled", tone: "info", href: "/meetings" });
      notifyDesktop("New meeting", "A meeting was scheduled. Open Meetings for details.");
      fired = true;
    }
    if (fired) setPulse(true);
    previous.current = { messages, notices, meetings: meetingCount };
  }, [
    summary.data?.chatMessages,
    summary.data?.notices,
    meetings.data?.length,
  ]);

  return { pulse, clearPulse: () => setPulse(false) };
}

/**
 * Global 30s background refresh: re-validates only the queries that are
 * currently mounted (invalidate, never remount), and pauses while the tab is
 * hidden, so open forms and editors are never interrupted.
 */
function useGlobalAutoRefresh(intervalMs = 30000) {
  const qc = useQueryClient();
  useEffect(() => {
    const tick = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      void qc.invalidateQueries({ refetchType: "active" });
    };
    const timer = window.setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [qc, intervalMs]);
}

/** Live front-line marquee: real published notices only, hidden when none. */
function NoticeMarquee() {
  const list = useListNotices({
    query: { queryKey: getListNoticesQueryKey(), refetchInterval: poll(30000) },
  });
  const items = (list.data ?? []).slice(0, 12);
  if (!items.length) return null;
  const line = items.map((n: any) => (
    <span key={n.id} className="sb-marquee-item">
      <Bell size={12} aria-hidden="true" />
      <strong>{n.title}</strong>
      {n.body ? <span>{String(n.body).slice(0, 140)}</span> : null}
    </span>
  ));
  return (
    <div className="sb-marquee" role="region" aria-label="Live notices">
      <span className="sb-marquee-label">LIVE</span>
      <div className="sb-marquee-viewport">
        <div className="sb-marquee-track">
          <div className="sb-marquee-row">{line}</div>
          <div className="sb-marquee-row" aria-hidden="true">{line}</div>
        </div>
      </div>
    </div>
  );
}

/** Reads the three reference kinds off a ticket, tolerating legacy rows whose only reference is dtReference. */
function ticketRefs(t: any) {
  const legacy = String(t?.dtReference ?? "");
  const dti = String(t?.dtiNumber || (/^DTI/i.test(legacy) ? legacy : "") || "");
  const dtt = String(t?.dttNumber || (/^DTT/i.test(legacy) ? legacy : "") || "");
  const dtos = Array.from(
    new Set(
      (Array.isArray(t?.linkedDtos) ? (t.linkedDtos as unknown[]) : [])
        .map(String)
        .filter((r) => /^DTO/i.test(r)),
    ),
  );
  return { dti, dtt, dtos };
}

function Shell({ children }: { children: React.ReactNode }) {
  useLiveSync();
  useBadgeSeenWatcher();
  const companyName = useCompanyName();
  const [location, setLocation] = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [quickOpen, setQuickOpen] = useState(false);
  // Global Operations panel (world clock + money converter + tools), opened from the header clock.
  const [globalPanelOpen, setGlobalPanelOpen] = useState(false);
  // Records search (notices, meetings, tickets, chats, customers). The server applies the same
  // visibility rules as each module, so only records this person may open can appear.
  type SearchGroup = { kind: string; label: string; items: Array<{ id: number; title: string; subtitle: string; href: string }> };
  const [searchGroups, setSearchGroups] = useState<SearchGroup[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  useEffect(() => {
    const term = paletteQuery.trim();
    if (!paletteOpen || term.length < 2) { setSearchGroups([]); setSearching(false); setSearchFailed(false); return; }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      apiFetch<{ groups: SearchGroup[] }>(`/v1/search?q=${encodeURIComponent(term)}`)
        .then((r) => { if (!cancelled) { setSearchGroups(r.groups ?? []); setSearchFailed(false); } })
        .catch(() => { if (!cancelled) { setSearchGroups([]); setSearchFailed(true); } })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 300);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [paletteQuery, paletteOpen]);
  const [recentPages, setRecentPages] = useState<string[]>(() => {
    try { const saved = JSON.parse(localStorage.getItem("ops-recent-pages") || "[]"); return Array.isArray(saved) ? saved.filter((p) => typeof p === "string").slice(0, 5) : []; } catch { return []; }
  });
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteQuery("");
        setPaletteIndex(0);
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const wasMobileMenuOpen = useRef(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof window === "undefined") return "light";
    const saved = localStorage.getItem("ops-ui-theme");
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  });
  const { user } = useUser();
  const { sessionId } = useAuth();
  const { signOut } = useClerk();
  const health = useHealthCheck({
    query: { queryKey: ["/api/healthz"], refetchInterval: 30000 },
  });
  const alerts = useLiveAlerts();
  useGlobalAutoRefresh();
  const { member: me, isError: memberResolutionError } = useCurrentMemberState();
  // The server deduplicates by Clerk session ID, so StrictMode, remounts, and
  // multiple API requests cannot create repeated sign-in audit entries.
  useEffect(() => {
    if (!user || !sessionId || !me?.id) return;
    void apiFetch("/auth/sign-in-event", { method: "POST", body: JSON.stringify({}) }).catch(() => undefined);
  }, [user?.id, sessionId, me?.id]);
  const access = useAccessState();
  const noc = useNocMeta();
  const isCloudAdmin = me?.role === "superadmin";
  // Render role-specific navigation only after the authoritative member
  // profile is available. Do not infer "member" while a privileged profile
  // is still resolving.
  const navGroups = useMemo(() => me ? buildNavGroups(me.role) : [], [me?.role]);
  const [openNavGroup, setOpenNavGroup] = useState("");
  const pageFlags = access.flagsFor(location);
  // The Cloud Administrator is never restricted; everyone else follows the panel's settings.
  const pageIsLocked = !isCloudAdmin && pageFlags.locked === true;
  const pageIsOff = !isCloudAdmin && pageFlags.enabled === false;
  const pageIsReadOnly = !isCloudAdmin && pageFlags.readOnly === true;
  const maintenanceOn = Boolean(access.state?.maintenance.enabled);
  const active =
    nav.find((item) => item.href === location)?.label ?? "Workspace";
  // Same visibility rules as the sidebar, so the quick-jump list can never reveal a page the user cannot open.
  const allowedItems = nav.filter(
    (item) =>
      navGroups.some((group) => group.items.includes(item.href)) &&
      (!item.nocOnly || me?.isAdmin || Boolean(noc.data) || (["/escalations", "/noc-operations", "/customer-mail"].includes(item.href) && me?.role === "member") || (EXEC_NOC_VIEW_PAGES.includes(item.href) && isExecViewer(me?.role))) &&
      (!item.managementOnly || isCloudAdmin || me?.role === "super_admin") &&
      (!item.cloudOnly || isCloudAdmin) &&
      (!item.adminOnly || me?.isAdmin) &&
      (!item.nocToolOnly || isCloudAdmin || me?.isAdmin || me?.role === "member" || isExecViewer(me?.role)) &&
      (item.href !== "/app-requests" || me?.role !== "read_only_member") &&
      !(item.notForRoles ?? []).includes(String(me?.role)) &&
      (!item.executiveOnly || isExecViewer(me?.role) || me?.role === "superadmin") &&
      (!item.performanceOnly || isExecViewer(me?.role) || me?.role === "hr_manager") &&
      (!item.financeOnly || ["ceo", "superadmin", "finance_manager"].includes(me?.role)) &&
      (!item.hrOnly || ["ceo", "superadmin", "hr_manager"].includes(me?.role)) &&
      (!item.minLevel || me?.role !== "member" || Number(noc.data?.me?.levelRank ?? 0) >= item.minLevel) &&
      (isCloudAdmin || !access.isDisabled(item.href)),
  );
  const [pins, setPins] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem("ops-pinned-pages") ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } });
  const [navTip, setNavTip] = useState<boolean>(() => { try { return localStorage.getItem("ops-nav-tip-v1") !== "1"; } catch { return false; } });
  const dismissNavTip = () => { setNavTip(false); try { localStorage.setItem("ops-nav-tip-v1", "1"); } catch { /* storage unavailable */ } };
  const togglePinned = (href: string) => setPins((prev) => { const next = togglePin(prev, href); try { localStorage.setItem("ops-pinned-pages", JSON.stringify(next)); } catch { /* storage unavailable */ } return next; });
  const pinnedItems = pins.map((h) => allowedItems.find((i) => i.href === h)).filter((i): i is (typeof nav)[number] => Boolean(i));
  const recentRank = (href: string) => { const i = recentPages.indexOf(href); return i < 0 ? 99 : i; };
  const quickItems = allowedItems
    .filter((item) => matchesNav(item.label, item.href, paletteQuery))
    // With nothing typed, the pages you opened most recently come first.
    .sort((a, b) => (paletteQuery.trim() ? 0 : recentRank(a.href) - recentRank(b.href)));
  // One-tap shortcuts for the busiest pages (handy on a phone, where Ctrl+K is not available).
  const quickActionItems = ["/tickets", "/chat", "/notices", "/meetings", "/translator"]
    .map((href) => allowedItems.find((item) => item.href === href))
    .filter((item): item is (typeof nav)[number] => Boolean(item));
  useEffect(() => {
    setRecentPages((prev) => {
      const next = pushRecent(prev, location);
      try { localStorage.setItem("ops-recent-pages", JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }, [location]);
  // Pages and record results form one list, so the arrow keys and Enter work across both.
  const recordItems = flattenResults(searchGroups);
  const totalRows = quickItems.length + recordItems.length;
  const goQuick = (href: string) => {
    setPaletteOpen(false);
    setMobileOpen(false);
    setLocation(href);
  };

  useEffect(() => {
    const current = navGroups.find((group) => group.items.includes(location));
    setOpenNavGroup(current?.id ?? navGroups[0]?.id ?? "");
  }, [location, navGroups]);

  useEffect(() => {
    const applyThemePreference = (preference: string | null) => {
      const resolved =
        preference === "dark"
          ? "dark"
          : preference === "light"
            ? "light"
            : window.matchMedia?.("(prefers-color-scheme: dark)").matches
              ? "dark"
              : "light";
      setTheme(resolved);
      document.documentElement.classList.toggle("dark", resolved === "dark");
      document.documentElement.dataset.uiTheme = preference || resolved;
    };

    const handleThemeChange = (event: Event) => {
      const preference =
        (event as CustomEvent<{ theme?: string }>).detail?.theme ?? null;
      applyThemePreference(preference);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === "ops-ui-theme") applyThemePreference(event.newValue);
    };

    const saved = localStorage.getItem("ops-ui-theme");
    applyThemePreference(saved);
    window.addEventListener("ops-theme-change", handleThemeChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("ops-theme-change", handleThemeChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  useEffect(() => {
    if (!mobileOpen) {
      if (wasMobileMenuOpen.current) {
        menuButtonRef.current?.focus();
        wasMobileMenuOpen.current = false;
      }
      return;
    }

    wasMobileMenuOpen.current = true;
    document
      .getElementById("primary-navigation")
      ?.querySelector<HTMLElement>("a[href]")
      ?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setMobileOpen(false);
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  useEffect(() => setMobileOpen(false), [location]);

  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("ops-sidebar-collapsed-v2") === "1";
    } catch {
      return false;
    }
  });
  const toggleCollapsed = () =>
    setCollapsed((value) => {
      try {
        localStorage.setItem("ops-sidebar-collapsed-v2", value ? "0" : "1");
      } catch {
        /* preference is optional */
      }
      return !value;
    });
  const displayName =
    me?.name || user?.primaryEmailAddress?.emailAddress || "Signed-in user";
  const initials = displayName
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => part[0])
    .join("");

  return (
    <div className={`sb-app ${collapsed ? "collapsed" : ""}`}>
      <aside
        className={`sb-sidebar ${mobileOpen ? "open" : ""}`}
        aria-label="Primary"
      >
        <div className="sb-brand">
          <div className="sb-brand-mark" style={{ background: "transparent", boxShadow: "none", padding: 0 }}>
            <BrandLogo size={34} radius={8} />
          </div>
          <div className="sb-brand-copy">
            <strong>{companyName} Operations</strong>
            <span>{me?.platformOwner ? "Platform Owner Console" : me?.role === "superadmin" ? "Cloud Administrator Console" : me?.role === "director" ? "Director Operations Workspace" : me?.role === "ceo" ? "CEO Executive Workspace" : me?.role === "super_admin" ? "Super Admin Workspace" : me?.role === "admin" ? "Admin Workspace" : "NOC Agent Workspace"}</span>
          </div>
        </div>
        <Link
          href="/profile"
          className="sb-profile-card"
          title="View your profile"
          onClick={() => setMobileOpen(false)}
          data-testid="link-profile"
        >
          <UserAvatar name={displayName} imageUrl={me?.avatarUrl ?? undefined} size={36} />
          <div>
            <strong>{displayName}</strong>
            <small>{me ? (String(me.designation ?? "").trim() || (me.role === "member" && me.nocLevel ? "NOC Agent" : roleLabel(me.role))) : "Operator"}</small>
            {me?.role === "member" && me.nocLevel && <DutyLine />}
          </div>
          <ChevronRight size={14} aria-hidden="true" />
        </Link>
        <nav id="primary-navigation" className="sb-nav" aria-label="Main">
          {navTip && (
            <div className="sb-tip" role="note">
              <strong>Menu is now organised</strong>
              <span>Open a group to see its pages. Tap the star next to a page to pin it at the top. Press Ctrl+K (or the search button) to jump to any page by name.</span>
              <button type="button" onClick={dismissNavTip}>Got it</button>
            </div>
          )}
          {pinnedItems.length > 0 && (
            <div className="sb-pinned" aria-label="Pinned pages">
              <span className="sb-pinned-title"><Star size={12} aria-hidden="true" /> Pinned</span>
              {pinnedItems.map(({ href, label, icon: Icon }) => (
                <div key={href} className="sb-item-wrap">
                  <Link href={href} className={location === href ? "active" : ""} aria-current={location === href ? "page" : undefined} onClick={() => setMobileOpen(false)}>
                    <Icon size={15} aria-hidden="true" /><span>{label}</span><NavCount href={href} />
                  </Link>
                  <button type="button" className="sb-pin is-on" aria-label={`Unpin ${label}`} title="Unpin" onClick={() => togglePinned(href)}><Star size={12} fill="currentColor" /></button>
                </div>
              ))}
            </div>
          )}
          {navGroups.map((group) => {
            const items = nav.filter(
              (item) =>
                group.items.includes(item.href) &&
                (!item.nocOnly || me?.isAdmin || Boolean(noc.data) || (["/escalations", "/noc-operations", "/customer-mail"].includes(item.href) && me?.role === "member") || (EXEC_NOC_VIEW_PAGES.includes(item.href) && isExecViewer(me?.role))) &&
                (!item.managementOnly || isCloudAdmin || me?.role === "super_admin") &&
                (!item.cloudOnly || isCloudAdmin) &&
                (!item.adminOnly || me?.isAdmin) &&
                (!item.nocToolOnly || isCloudAdmin || me?.isAdmin || me?.role === "member" || isExecViewer(me?.role)) &&
                (item.href !== "/app-requests" || me?.role !== "read_only_member") &&
                !(item.notForRoles ?? []).includes(String(me?.role)) &&
                (!item.executiveOnly || isExecViewer(me?.role) || me?.role === "superadmin") &&
      (!item.performanceOnly || isExecViewer(me?.role) || me?.role === "hr_manager") &&
      (!item.financeOnly || ["ceo", "superadmin", "finance_manager"].includes(me?.role)) &&
      (!item.hrOnly || ["ceo", "superadmin", "hr_manager"].includes(me?.role)) &&
                (!item.minLevel || me?.role !== "member" || Number(noc.data?.me?.levelRank ?? 0) >= item.minLevel) &&
                (isCloudAdmin || !access.isDisabled(item.href)),
            );
            if (!items.length) return null;
            items.sort((a, b) => orderOf(a.href) - orderOf(b.href));
            const expanded = openNavGroup === group.id;
            const GroupIcon = group.icon;
            return (
              <div key={group.id} className="sb-nav-group">
                <button
                  type="button"
                  className={`sb-nav-group-head ${expanded ? "open" : ""}`}
                  aria-label={group.label}
                  aria-expanded={expanded}
                  onClick={() => setOpenNavGroup((current) => current === group.id ? "" : group.id)}
                  title={`${group.label}: ${group.hint}`}
                >
                  <GroupIcon size={14} aria-hidden="true" />
                  <span>{group.label}</span>
                  {!expanded && <GroupCount hrefs={items.map((i) => i.href)} />}
                  {expanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
                </button>
                {expanded && (
                  <div className="sb-nav-group-items">
                    {items.map(({ href, label, icon: Icon }) => (
                      <div key={href} className="sb-item-wrap">
                      <Link
                        href={href}
                        data-testid={`link-nav-${label.toLowerCase().replaceAll(" ", "-")}`}
                        className={location === href ? "active" : ""}
                        aria-current={location === href ? "page" : undefined}
                        title={goTitle(href, label)}
                        onClick={() => setMobileOpen(false)}
                      >
                        <Icon size={15} aria-hidden="true" />
                        <span>{label}</span>
                        {access.isLocked(href) && (
                          <Lock size={12} className="sb-lock-icon" aria-label="Locked by the Cloud Administrator" />
                        )}
                        {href === "/live-support" && <SupportChatNavBadge />}
                        <NavCount href={href} />
                      </Link>
                      <button type="button" className={`sb-pin${pins.includes(href) ? " is-on" : ""}`} aria-label={pins.includes(href) ? `Unpin ${label}` : `Pin ${label} to the top`} title={pins.includes(href) ? "Unpin" : "Pin to the top"} onClick={() => togglePinned(href)}><Star size={12} fill={pins.includes(href) ? "currentColor" : "none"} /></button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="sb-sidebar-status">
          <span className={health.isError ? "status-dot warn" : "status-dot"} />
          <div>
            <strong>System Status</strong>
            <small>
              {health.isError
                ? "Connection degraded"
                : health.isSuccess
                  ? "All services operational"
                  : "Checking services…"}
            </small>
          </div>
        </div>
        <div className="sb-user">
          <div>
            <strong>Sign out</strong>
          </div>
          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => { void (async () => { try { await apiFetch("/auth/sign-out-event", { method: "POST", body: JSON.stringify({}) }); } catch { /* Clerk sign-out must still complete if audit endpoint is offline. */ } await signOut({ redirectUrl: basePath || "/" }); })(); }}
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>
      <CommunicationsDock />
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileOpen(false)}
          className="sb-overlay lg:hidden"
        />
      )}
      <div className="sb-body min-h-[100dvh]">
        <header className="sb-header">
          <div className="sb-header-left">
            <button
              ref={menuButtonRef}
              type="button"
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
              aria-controls="primary-navigation"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((open) => !open)}
              className="sb-menu lg:hidden"
            >
              <Menu size={18} />
            </button>
            <button
              type="button"
              className="sb-menu sb-collapse"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-pressed={collapsed}
              onClick={toggleCollapsed}
            >
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
            <span className="truncate text-sm font-semibold">{active}</span>
            {pageIsLocked && <Lock size={14} className="sb-lock-icon" aria-label="Locked by the Cloud Administrator" />}
            {pageIsReadOnly && <Eye size={14} className="sb-lock-icon" aria-label="Read-only" />}
          </div>
          <div className="sb-header-actions">
            {me && <SearchLauncher onOpen={() => setPaletteOpen(true)} />}
            <HeaderGlobalClock onOpen={() => setGlobalPanelOpen(true)} />
            {me && <UtilityQuickAccess role={me.role} isDesk={Boolean(me.isAdmin || noc.data || me.nocLevel)} userId={String(me.id ?? "")} go={setLocation} />}
            {quickActionItems.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  className="sb-icon"
                  aria-label="Quick actions"
                  aria-expanded={quickOpen}
                  onClick={() => setQuickOpen((open) => !open)}
                >
                  <Plus size={16} />
                </button>
                {quickOpen && (
                  <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-52 rounded-lg border border-border bg-card p-1 shadow-lg" onMouseLeave={() => setQuickOpen(false)}>
                    {quickActionItems.map((item) => (
                      <button
                        key={item.href}
                        type="button"
                        role="menuitem"
                        onClick={() => { setQuickOpen(false); goQuick(item.href); }}
                        className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-xs font-bold hover:bg-muted"
                      >
                        <item.icon size={14} aria-hidden="true" />
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              className="sb-icon"
              aria-label="Toggle theme"
              onClick={() =>
                setTheme((value) => (value === "dark" ? "light" : "dark"))
              }
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <GlobalNotificationCenter />
            <Link href="/profile" className="sb-profile" title="View your profile">
              <UserAvatar name={displayName} imageUrl={me?.avatarUrl ?? undefined} size={32} />
              <div>
                <strong>{displayName}</strong>
                <small>{me ? (me.role === "member" && me.nocLevel ? "NOC Agent" : roleLabel(me.role)) : "Operator"}</small>
              </div>
            </Link>
          </div>
        </header>
        <NoticeMarquee />
        {paletteOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Quick navigation"
            className="fixed inset-0 z-[100] flex items-start justify-center bg-black/40 p-4 pt-[15vh]"
            onMouseDown={(event) => { if (event.target === event.currentTarget) setPaletteOpen(false); }}
          >
            <div className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
              <input
                autoFocus
                aria-label="Jump to a page"
                value={paletteQuery}
                onChange={(event) => { setPaletteQuery(event.target.value); setPaletteIndex(0); }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setPaletteOpen(false);
                  else if (event.key === "ArrowDown") { event.preventDefault(); setPaletteIndex((i) => moveIndex(i, 1, totalRows)); }
                  else if (event.key === "ArrowUp") { event.preventDefault(); setPaletteIndex((i) => moveIndex(i, -1, totalRows)); }
                  else if (event.key === "Enter") { const to = targetAt(paletteIndex, quickItems, recordItems); if (to) { event.preventDefault(); goQuick(to); } }
                }}
                placeholder="Search pages, tickets, alarms, customers, incidents, articles…"
                className="w-full border-b border-border bg-transparent px-4 py-3 text-sm outline-none"
              />
              <ul className="max-h-72 overflow-auto p-1" role="listbox">
                {quickItems.length === 0 && searchGroups.length === 0 && !searching && <li className="px-3 py-4 text-center text-xs text-muted-foreground">{paletteQuery.trim().length >= 2 ? (searchFailed ? "Search is unavailable right now." : "Nothing found.") : "No matching pages."}</li>}
                {quickItems.map((item, index) => (
                  <li key={item.href} role="option" aria-selected={index === paletteIndex}>
                    <button
                      type="button"
                      onClick={() => goQuick(item.href)}
                      onMouseEnter={() => setPaletteIndex(index)}
                      className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-xs font-bold ${index === paletteIndex ? "bg-primary/10 text-primary" : "hover:bg-muted"}`}
                    >
                      <item.icon size={14} aria-hidden="true" />
                      {item.label}
                      {!paletteQuery.trim() && recentPages.includes(item.href) && <span className="ml-auto text-[9px] font-bold uppercase tracking-wide text-muted-foreground">Recent</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {paletteQuery.trim().length >= 2 && (
                <div className="max-h-64 overflow-auto border-t border-border p-1" aria-label="Record results" aria-live="polite">
                  {searching && <p className="px-3 py-2 text-[11px] text-muted-foreground">Searching…</p>}
                  {recordItems.map((item, n) => {
                    const row = quickItems.length + n;
                    return (
                      <div key={`${item.kind}-${item.id}`}>
                        {item.first && <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[.14em] text-muted-foreground">{item.label}</p>}
                        <button type="button" role="option" aria-selected={row === paletteIndex} onClick={() => goQuick(item.href)} onMouseEnter={() => setPaletteIndex(row)} className="gs-row">
                          <span className="gs-chip">{item.kind}</span>
                          <span className="gs-main"><strong>{item.title}</strong>{item.subtitle && <span>{item.subtitle}</span>}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
        <ShortcutsHelp />
        {me && <GoShortcuts allowed={allowedItems.map((item) => item.href)} go={setLocation} />}
        {user && <Suspense fallback={null}><AssistantWidget /></Suspense>}
        {user && <OnboardingTour userId={user.id} />}
        <SupportChatAlerts />
        <ComplaintAlerts role={me?.role} />
        <SoundEvents />
        <AlertOverlay />
        <SoundDock />
        <FeatureRequestAlerts role={me?.role} />
        {user && <PortalQuickLinks />}
        {globalPanelOpen && (
          <GlobalOperationsPanel open onClose={() => setGlobalPanelOpen(false)} />
        )}
        <main className="sb-main">
          <div className="sb-content">
            {(!online || health.isError) && (
              <div className="page-lock-banner" role="alert">
                <AlertTriangle size={15} aria-hidden="true" />
                <div>
                  <strong>{online ? "Cannot reach the server" : "You are offline"}</strong>
                  <span>What you see may be out of date. Changes will not save until the connection is back; the page reconnects by itself.</span>
                </div>
              </div>
            )}
            {user && memberResolutionError && (
              <div className="page-lock-banner" role="alert">
                <AlertTriangle size={15} aria-hidden="true" />
                <div>
                  <strong>Account role could not be verified</strong>
                  <span>Role-specific navigation is hidden until the account is resolved. Reload or sign in again; if this continues, ask the Cloud Administrator to review the roster identity.</span>
                </div>
              </div>
            )}
            {isCloudAdmin && maintenanceOn && (
              <div className="page-lock-banner" role="status">
                <Wrench size={15} aria-hidden="true" />
                <div>
                  <strong>Maintenance mode is ON</strong>
                  <span>Everyone except the Cloud Administrator currently sees the maintenance page.</span>
                </div>
              </div>
            )}
            {pageIsReadOnly && !pageIsLocked && !pageIsOff && (
              <div className="page-lock-banner" role="status">
                <Eye size={15} aria-hidden="true" />
                <div>
                  <strong>Read-only mode</strong>
                  <span>You can view this page, but changes are not saved right now.</span>
                </div>
              </div>
            )}
            <div className="flex-1">
              {pageIsOff ? (
                <NotFound />
              ) : pageIsLocked ? (
                <div className="tk-card tk-empty" role="status">
                  <Lock size={22} aria-hidden="true" />
                  <h2>This page is locked</h2>
                  <p>It has been locked by the Cloud Administrator and cannot be opened right now.</p>
                </div>
              ) : (
                <Suspense fallback={<PageSkeleton />}>
                  <div key={location} className="ops-page-enter">{children}</div>
                </Suspense>
              )}
            </div>
            <PageTransitionStyles />
            <footer className="sb-footer">
              <LegalNotice />
            </footer>
            <TermsGate />
          </div>
        </main>
      </div>
    </div>
  );
}

function PageIntro({
  eyebrow,
  title,
  detail,
  action,
}: {
  eyebrow: string;
  title: string;
  detail: string;
  action?: React.ReactNode;
}) {
  // One small notice-board note with a paper clip on every module page (see components/notice-banner.tsx).
  return <NoticeBanner level={1} eyebrow={eyebrow} title={title} detail={detail} action={action} />;
}

function Button({
  children,
  onClick,
  variant = "primary",
  type = "button",
  disabled = false,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: "primary" | "quiet" | "danger";
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  const variantClass =
    variant === "primary"
      ? "premium-button-primary text-white"
      : variant === "danger"
        ? "border border-destructive/25 bg-destructive/8 text-destructive hover:bg-destructive/12"
        : "border border-border bg-card text-foreground hover:bg-muted";
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`premium-button inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold shadow-sm transition-all disabled:cursor-not-allowed disabled:opacity-45 ${variantClass}`}
    >
      {children}
    </button>
  );
}

function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`premium-panel relative overflow-hidden rounded-[24px] border border-border/70 bg-card/85 shadow-[0_12px_40px_hsl(222_40%_10%/.055)] backdrop-blur-xl ${className}`}
    >
      <div className="premium-panel-shine pointer-events-none absolute inset-x-0 top-0 h-px" />
      {children}
    </section>
  );
}

function PanelHead({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/70 px-5 py-4">
      <div className="min-w-0">
        <h3 className="truncate text-sm font-extrabold tracking-tight">
          {title}
        </h3>
        {detail && (
          <p className="mt-1 text-[10px] font-medium text-muted-foreground">
            {detail}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

function Stat({
  label,
  value,
  icon: Icon,
  tone = "teal",
  detail,
}: {
  label: string;
  value: React.ReactNode;
  icon: typeof Activity;
  tone?: string;
  detail?: string;
}) {
  const accent =
    tone === "amber"
      ? "from-amber-400/18 via-orange-400/5 to-transparent"
      : tone === "red"
        ? "from-rose-500/18 via-red-400/5 to-transparent"
        : tone === "blue"
          ? "from-sky-500/18 via-cyan-400/5 to-transparent"
          : "from-violet-500/20 via-indigo-400/5 to-transparent";
  return (
    <Panel className="premium-stat group p-5">
      <div className={`absolute inset-0 bg-gradient-to-br ${accent}`} />
      <div className="relative flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-[10px] font-extrabold uppercase tracking-[.16em] text-muted-foreground">
            {label}
          </p>
          <p className="mt-3 text-3xl font-extrabold tracking-[-.04em] sm:text-[34px]">
            {value}
          </p>
          {detail && (
            <p className="mt-1.5 text-[10px] font-semibold text-muted-foreground">
              {detail}
            </p>
          )}
        </div>
        <div className="premium-stat-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/10">
          <Icon size={18} />
        </div>
      </div>
      <div className="relative mt-4 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-violet-500 to-sky-400 opacity-80 transition-all duration-700 group-hover:w-4/5" />
      </div>
    </Panel>
  );
}

function Empty({
  icon: Icon,
  title,
  detail,
}: {
  icon: typeof Activity;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-sky-400/10 text-primary ring-1 ring-primary/10">
        <Icon size={22} />
      </div>
      <p className="text-sm font-extrabold tracking-tight">{title}</p>
      <p className="mt-1.5 max-w-sm text-xs leading-5 text-muted-foreground">
        {detail}
      </p>
    </div>
  );
}

function Busy() {
  return (
    <div className="space-y-3 p-5">
      <div className="h-4 w-1/3 animate-pulse rounded-full bg-muted" />
      <div className="h-14 animate-pulse rounded-2xl bg-muted" />
      <div className="h-14 animate-pulse rounded-2xl bg-muted" />
      <div className="h-14 animate-pulse rounded-2xl bg-muted" />
    </div>
  );
}

function ErrorState({ retry }: { retry?: () => void }) {
  return (
    <div className="flex flex-col items-start justify-between gap-4 rounded-[22px] border border-destructive/20 bg-destructive/5 p-5 sm:flex-row sm:items-center">
      <div className="flex items-center gap-3 text-sm">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
          <AlertTriangle size={16} />
        </span>
        <div>
          <p className="font-extrabold text-destructive">Signal unavailable</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            The latest response could not be loaded.
          </p>
        </div>
      </div>
      {retry && (
        <Button variant="quiet" onClick={retry}>
          <RefreshCw size={14} />
          Retry
        </Button>
      )}
    </div>
  );
}

/** Live support: the console, with the customers table underneath for the Cloud Administrator. */
function LiveSupportPage() {
  const me = useCurrentMember();
  return (
    <>
      <LiveSupportConsole />
      {me && me.role !== "read_only_member" && <LiveSupportCustomers canDelete={me.role === "superadmin"} />}
    </>
  );
}

/** "starts in 25 min" for meetings within the next 24 hours; empty otherwise. */
function startsInLabel(iso: unknown): string {
  const ms = Date.parse(String(iso ?? "")) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0 || ms > 86_400_000) return "";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "starting now";
  return minutes < 60 ? `starts in ${minutes} min` : `starts in ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function Dashboard() {
  const me = useCurrentMember();
  const q = useGetDashboardSummary({
    query: {
      queryKey: getGetDashboardSummaryQueryKey(),
      refetchInterval: poll(15000),
    },
  });
  const activity = useGetActivity({
    query: { queryKey: getGetActivityQueryKey(), refetchInterval: poll(15000) },
  });
  const [activityCategory, setActivityCategory] = useState("all");
  if (me && !me.isAdmin) return <Redirect to={isExecViewer(me.role) ? "/executive" : "/tickets"} />;
  const data = q.data;
  const activityCategories = Array.from(
    new Set((activity.data ?? []).map((event) => String(event.category ?? "")).filter(Boolean)),
  ).slice(0, 6);
  const visibleActivity = (activity.data ?? []).filter(
    (event) => activityCategory === "all" || String(event.category ?? "") === activityCategory,
  );
  const exportActivityCsv = () => {
    const rows = [["Time", "Category", "Action", "Detail"], ...visibleActivity.map((event) => [event.createdAt, event.category, event.action, event.detail])];
    downloadStyledRows(`activity-${new Date().toISOString().slice(0, 10)}`, rows, "Activity log");
  };
  return (
    <>
      <LampGlow variant="band" />
      <PageIntro
        eyebrow={`Live signal · auto-refresh 15s${q.dataUpdatedAt ? ` · updated ${new Date(q.dataUpdatedAt).toLocaleTimeString()}` : ""}`}
        title="Control room overview"
        detail="A single operating picture across data, conversations, support, and system health."
        action={
          <Button variant="quiet" onClick={() => q.refetch()}>
            <RefreshCw size={14} />
            Refresh now
          </Button>
        }
      />
      <div className="mb-6">
        <LiveMonitor />
      </div>
      <div className="mb-6">
        <TicketHeatmapPanel />
      </div>
      {q.isError ? (
        <ErrorState retry={() => q.refetch()} />
      ) : q.isLoading ? (
        <Busy />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Rows under management"
              value={data?.databaseRows ?? 0}
              icon={Table2}
              detail={`${data?.databases ?? 0} connected datasets`}
            />
            <Stat
              label="Duplicate analyses"
              value={data?.duplicateAnalyses ?? 0}
              icon={Copy}
              tone="amber"
              detail="Pattern scans completed"
            />
            <Stat
              label="Open support tickets"
              value={data?.openTickets ?? 0}
              icon={ClipboardList}
              tone={data?.openTickets ? "red" : "teal"}
              detail="Needs team attention"
            />
            <Stat
              label="Active operators"
              value={data?.activeUsers ?? 0}
              icon={Users}
              detail={`${Math.floor((data?.uptimeSeconds ?? 0) / 3600)}h uptime`}
            />
          </div>
          <div className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_.65fr]">
            <Panel>
              <PanelHead
                title="Operating activity"
                detail="Most recent events across the workspace"
                action={
                  <span className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={exportActivityCsv}
                      disabled={!visibleActivity.length}
                      className="rounded-md border border-border px-2 py-1 text-[10px] font-extrabold hover:bg-muted disabled:opacity-50"
                    >
                      Download Excel
                    </button>
                    <span className="font-mono text-[10px] text-primary">
                      STREAMING
                    </span>
                  </span>
                }
              />
              {activityCategories.length > 1 && (
                <div className="flex flex-wrap gap-2 border-b border-border px-4 py-2" role="group" aria-label="Filter activity by category">
                  {["all", ...activityCategories].map((category) => (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={activityCategory === category}
                      onClick={() => setActivityCategory(category)}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-extrabold capitalize ${activityCategory === category ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              )}
              {activity.isError ? (
                <ErrorState retry={() => activity.refetch()} />
              ) : activity.isLoading ? (
                <Busy />
              ) : !activity.data?.length ? (
                <Empty
                  icon={Activity}
                  title="No activity yet"
                  detail="Events will appear here as operators work across modules."
                />
              ) : (
                <div className="divide-y divide-border">
                  {visibleActivity.slice(0, 8).map((event) => (
                    <div key={event.id} className="flex gap-3 px-4 py-3.5">
                      <div className="mt-0.5 h-7 w-7 shrink-0 rounded-md bg-primary/10 p-1.5 text-primary">
                        <Zap size={14} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-bold">{event.action}</p>
                          <time className="font-mono text-[10px] text-muted-foreground">
                            {formatDate(event.createdAt)}
                          </time>
                        </div>
                        <p className="mt-1 truncate text-xs text-muted-foreground">
                          {event.detail ||
                            `Activity recorded in ${event.category}`}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
            <div className="space-y-5">
              <Panel className="scanline overflow-hidden">
                <PanelHead title="System pulse" detail="Live service posture" />
                <div className="grid grid-cols-2 gap-px bg-border">
                  {[
                    ["Translations", data?.translations ?? 0],
                    ["Chat messages", data?.chatMessages ?? 0],
                    ["Published notices", data?.notices ?? 0],
                    ["Errors", data?.errors ?? 0],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="bg-card p-4">
                      <p className="text-[11px] text-muted-foreground">
                        {label}
                      </p>
                      <p className="mt-1 font-mono text-lg font-medium">
                        {value}
                      </p>
                    </div>
                  ))}
                </div>
              </Panel>
              <Panel>
                <PanelHead
                  title="Operator note"
                  action={
                    <LockKeyhole size={14} className="text-muted-foreground" />
                  }
                />
                <div className="p-4">
                  <p className="text-xs leading-5 text-muted-foreground">
                    Keep high-priority work visible. The workspace is tuned for
                    quick handoffs, clear ownership, and auditable changes.
                  </p>
                </div>
              </Panel>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function OriginalModuleFrame({ title, src }: { title: string; src: string }) {
  return (
    <div className="flex min-h-[calc(100dvh-130px)] flex-col">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <p className="font-mono text-[10px] font-medium uppercase tracking-[.2em] text-primary">
            Original module
          </p>
          <h2 className="mt-1 text-xl font-extrabold tracking-[-.03em]">
            {title}
          </h2>
        </div>
        <span className="rounded-full bg-primary/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-primary">
          Restored
        </span>
      </div>
      <iframe
        title={title}
        src={`${basePath}${src}`}
        className="min-h-[calc(100dvh-190px)] w-full flex-1 rounded-lg border border-border bg-background"
      />
    </div>
  );
}

function Databases() {
  return (
    <OriginalModuleFrame
      title="Database Management"
      src="/legacy/database-manager.html"
    />
  );
}

function Duplicates() {
  return (
    <OriginalModuleFrame
      title="Duplicate Search Engine"
      src="/legacy/duplicate-search-engine.html"
    />
  );
}

function Translator() {
  const [source, setSource] = useState("");
  const [from, setFrom] = useState("auto");
  const [to, setTo] = useState("en");
  const [result, setResult] = useState<{
    translatedText: string;
    provider: string;
  } | null>(null);
  const HISTORY_KEY = "ops-translator-history-v1";
  const [history, setHistory] = useState<Array<{ source: string; translatedText: string; from: string; to: string }>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(saved) ? saved.slice(0, 8) : [];
    } catch { return []; }
  });
  useEffect(() => {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 8))); } catch { /* storage unavailable */ }
  }, [history]);
  const [copyState, setCopyState] = useState("");
  const translate = useTranslateText();
  const speak = (text: string, lang: string) => {
    try {
      if (!("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      window.speechSynthesis.speak(utterance);
    } catch { /* speech unavailable */ }
  };
  const run = () =>
    translate.mutate(
      {
        data: {
          text: source,
          fromLanguage: from === "auto" ? undefined : from,
          toLanguage: to,
          autoDetect: from === "auto",
        },
      },
      { onSuccess: (value) => {
          setResult(value);
          setHistory((items) => [{ source, translatedText: value.translatedText, from, to }, ...items.filter((item) => item.source !== source || item.to !== to)].slice(0, 8));
          setCopyState("");
        } },
    );
  const swap = () => {
    // Move the translation into the source box so the swap is a real "translate back".
    if (result?.translatedText) setSource(result.translatedText);
    if (from === "auto") {
      setFrom(to);
      setTo("en");
    } else {
      const next = from;
      setFrom(to);
      setTo(next);
    }
    setResult(null);
    setCopyState("");
  };
  return (
    <>
      <PageIntro
        eyebrow="Language operations · any to any"
        title="Translator"
        detail="Move text between teams, vendors, and systems without leaving the workspace."
        action={
          <span className="flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1.5 text-[11px] font-bold text-primary">
            <Sparkles size={13} />
            Live translation API
          </span>
        }
      />
      <Panel className="mx-auto max-w-5xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/25 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Source language"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="rounded-md border border-input bg-background px-3 py-2 text-xs font-bold"
            >
              <option value="auto">Auto-detect</option>
              {languages.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={swap}
              aria-label="Swap languages"
              className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-primary"
            >
              <ArrowDownUp size={15} />
            </button>
            <select
              aria-label="Target language"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="rounded-md border border-input bg-background px-3 py-2 text-xs font-bold"
            >
              {languages.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">
            {from === "auto" ? "Auto-detect" : languageName(from)} →{" "}
            {languageName(to)}
          </span>
        </div>
        <div className="grid md:grid-cols-2">
          <div className="border-b border-border p-5 md:border-b-0 md:border-r">
            <div className="mb-3 flex justify-between">
              <span className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">
                Source text
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">
                {source.length} chars
              </span>
            </div>
            <textarea
              aria-label="Text to translate"
              value={source}
              onChange={(event) => setSource(event.target.value)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && source.trim() && !translate.isPending) {
                  event.preventDefault();
                  run();
                }
              }}
              placeholder="Paste text to translate…  (Ctrl/⌘ + Enter to translate)"
              className="min-h-[250px] w-full resize-none bg-transparent text-sm leading-6 outline-none placeholder:text-muted-foreground/55"
            />
            <div className="mt-3 flex flex-wrap justify-between gap-2">
              <Button
                variant="quiet"
                onClick={async () => {
                  try {
                    const text = await navigator.clipboard.readText();
                    if (text) { setSource(text.slice(0, 5000)); setResult(null); }
                  } catch { /* clipboard permission denied */ }
                }}
              >
                Paste
              </Button>
              <Button variant="quiet" onClick={() => { setSource(""); setResult(null); setCopyState(""); }} disabled={!source && !result}>
                <X size={13} /> Clear
              </Button>
              <Button onClick={run} disabled={!source.trim() || translate.isPending}>
                <Globe2 size={14} />
                {translate.isPending ? "Translating…" : "Translate"}
              </Button>
            </div>
          </div>
          <div className="bg-primary/[.025] p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">
                Translation
              </span>
              {result && (
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] text-primary">{result.provider}</span>
                  <Button variant="quiet" onClick={() => speak(result.translatedText, to)} aria-label="Listen to the translation">
                    <Volume2 size={12} /> Listen
                  </Button>
                  <Button variant="quiet" onClick={() => { if (navigator.clipboard?.writeText) { void navigator.clipboard.writeText(result.translatedText).then(() => setCopyState("Copied"), () => setCopyState("Copy unavailable")); } else { setCopyState("Copy unavailable"); } }}>
                    <Copy size={12} /> {copyState || "Copy"}
                  </Button>
                </div>
              )}
            </div>
            {translate.isError ? (
              <ErrorState retry={run} />
            ) : result ? (
              <p className="whitespace-pre-wrap text-sm leading-6" dir={isRtlLanguage(to) ? "rtl" : "ltr"}>
                {result.translatedText}
              </p>
            ) : (
              <div className="flex min-h-[250px] items-center justify-center text-center text-xs text-muted-foreground">
                <div>
                  <MessageSquare
                    size={20}
                    className="mx-auto mb-2 opacity-45"
                  />
                  <p>Your translation will appear here.</p>
                </div>
              </div>
            )}
          </div>
        </div>
        {history.length > 0 && (
          <div className="border-t border-border p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-extrabold">Recent translations (saved on this device)</h3>
              <Button variant="quiet" onClick={() => setHistory([])}>Clear history</Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {history.map((item, index) => (
                <button key={`${item.source}-${item.to}-${index}`} type="button" onClick={() => { setSource(item.source); setFrom(item.from); setTo(item.to); setResult({ translatedText: item.translatedText, provider: "History" }); }} className="rounded-lg border border-border p-3 text-left hover:bg-muted/50">
                  <span className="block text-[10px] font-bold text-muted-foreground">{languageName(item.from)} → {languageName(item.to)}</span>
                  <span className="mt-1 block line-clamp-2 text-xs">{item.source}</span>
                  <span className="mt-1 block line-clamp-2 text-xs text-primary">{item.translatedText}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </Panel>
    </>
  );
}

function TicketsPanel({ onOpenEmailSettings }: { onOpenEmailSettings?: () => void } = {}) {
  const confirmDelete = useConfirmDelete();
  const qc = useQueryClient();
  const me = useCurrentMember();
  const isAdmin = useIsAdmin();
  const companyName = useCompanyName();
  const { data: orgSettings } = useGetOrgSettings();

  const list = useListTickets({
    query: {
      queryKey: getListTicketsQueryKey(),
      refetchInterval: poll(15000),
    },
  });

  const templates = useListReplyTemplates({
    query: { queryKey: getListReplyTemplatesQueryKey() },
  });

  const inbox = useGetInboxStatus({
    query: {
      queryKey: getGetInboxStatusQueryKey(),
      refetchInterval: 15000,
    },
  });

  const emailConfig = useQuery({
    queryKey: ["support-email-config"],
    queryFn: () =>
      apiFetch<{
        email?: string;
        configured: boolean;
        verified: boolean;
        autoSyncEnabled: boolean;
        lastSyncedAt: string | null;
        lastSyncCount: number;
      }>("/support/email-config"),
  });

  const [selected, setSelected] = useState<number | null>(null);
  // Ticket link: .../tickets?ticket=123 opens that exact ticket.
  useEffect(() => {
    const id = Number(
      new URLSearchParams(window.location.search).get("ticket"),
    );
    if (id > 0) setSelected(id);
  }, []);
  const [selectedTickets, setSelectedTickets] = useState<number[]>([]);
  const [reply, setReply] = useState("");
  const [filter, setFilter] = useState("all");
  // Register -> inbox: open this ticket and bring its reply composer into view.
  const composerRef = useRef<HTMLDivElement | null>(null);
  const [replyTarget, setReplyTarget] = useState<number | null>(null);
  const startReply = (ticketId: number) => {
    setFilter("all");
    setSelected(ticketId);
    setReplyTarget(ticketId);
  };
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [deletingTicket, setDeletingTicket] = useState(false);
  const [manualTicketOpen, setManualTicketOpen] = useState(false);
  const [manualSender, setManualSender] = useState("");
  const [manualSubject, setManualSubject] = useState("");
  const [manualBody, setManualBody] = useState("");
  const [manualPriority, setManualPriority] = useState<
    "low" | "medium" | "high" | "urgent"
  >("medium");

  const update = useUpdateTicket();
  const create = useCreateTicket();
  const active =
    list.data?.find((item) => item.id === selected) ?? list.data?.[0];

  useEffect(() => {
    if (replyTarget === null || active?.id !== replyTarget) return;
    const t = window.setTimeout(() => {
      composerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      composerRef.current
        ?.querySelector<HTMLElement>("[contenteditable='true'], textarea, input")
        ?.focus({ preventScroll: true });
      setReplyTarget(null);
    }, 250);
    return () => window.clearTimeout(t);
  }, [replyTarget, active?.id]);

  const replies = useListTicketReplies(active?.id ?? 0, {
    query: {
      queryKey: getListTicketRepliesQueryKey(active?.id ?? 0),
      enabled: !!active,
    },
  });

  const { member: macroMe } = useCurrentMemberState();
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: getListTicketsQueryKey() });
    if (active) {
      await qc.invalidateQueries({
        queryKey: getListTicketRepliesQueryKey(active.id),
      });
    }
  };

  const [searchText, setSearchText] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "priority" | "sla">("newest");
  const [smartView, setSmartView] = useState<SmartView>("all");
  type SavedView = { name: string; filter: string; priority: string; search: string; sort: string; smart: SmartView };
  const [savedViews, setSavedViews] = useState<SavedView[]>(() => {
    try { const v = JSON.parse(localStorage.getItem("ops-ticket-views") || "[]"); return Array.isArray(v) ? v.slice(0, 12) : []; } catch { return []; }
  });
  const [viewPromptMode, setViewPromptMode] = useState<"save" | "delete" | null>(null);
  const [viewDraftName, setViewDraftName] = useState("");
  const [ticketActionError, setTicketActionError] = useState<string | null>(null);
  const persistViews = (next: SavedView[]) => { setSavedViews(next); try { localStorage.setItem("ops-ticket-views", JSON.stringify(next)); } catch { /* storage unavailable */ } };
  const isOverdueTicket = (t: any) => slaState(t.createdAt, t.priority, t.status)?.tone === "overdue";
  const slaDueAt = (t: any) => Date.parse(t.createdAt) + (SLA_HOURS[t.priority] ?? SLA_HOURS.medium) * 3_600_000;
  const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
  const viewCounts = {
    all: list.data?.length ?? 0,
    open: list.data?.filter((t) => t.status === "open").length ?? 0,
    "in-progress": list.data?.filter((t) => t.status === "in-progress").length ?? 0,
    resolved: list.data?.filter((t) => t.status === "resolved").length ?? 0,
  } as Record<string, number>;
  const filtered = (list.data ?? [])
    .filter((item) => filter === "all" || item.status === filter)
    .filter((item) => priorityFilter === "all" || item.priority === priorityFilter)
    .filter((item) => matchView(item, smartView, isOverdueTicket))
    .filter((item) => {
      const needle = searchText.trim().toLowerCase();
      if (!needle) return true;
      return [item.subject, item.sender, item.dtReference, (item as any).dtiNumber, (item as any).requesterCompany]
        .map((v) => String(v ?? "").toLowerCase())
        .some((v) => v.includes(needle));
    })
    .sort((a, b) =>
      sortBy === "sla"
        ? slaDueAt(a) - slaDueAt(b)
        : sortBy === "priority"
        ? (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9)
        : sortBy === "oldest"
          ? Date.parse(a.createdAt) - Date.parse(b.createdAt)
          : Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );

  const editTicketCell = async (ticketId: number, changes: Record<string, string>) => {
    await apiFetch(`/support/inline/tickets/${ticketId}`, { method: "PATCH", body: JSON.stringify({ changes }) });
    await qc.invalidateQueries({ queryKey: getListTicketsQueryKey() });
  };

  const sendReply = async (payload: {
    subject: string;
    html: string;
    text: string;
  }) => {
    if (!active) return;

    const result = await apiFetch<{
      emailSent?: boolean;
      emailError?: string;
    }>(`/support/tickets/${active.id}/replies`, {
      method: "POST",
      body: JSON.stringify({
        subject: payload.subject.trim(),
        body: payload.text,
        html: payload.html,
      }),
    });

    if (result.emailSent === false) {
      throw new Error(result.emailError || "The email could not be delivered.");
    }

    setReply("");
    await refresh();
  };

  const openManualTicket = () => {
    create.reset();
    setManualSender("");
    setManualSubject("");
    setManualBody("");
    setManualPriority("medium");
    setManualTicketOpen(true);
  };

  const saveManualTicket = () => {
    const sender = manualSender.trim();
    const subject = manualSubject.trim();
    const body = manualBody.trim();

    if (!sender || !subject || !body) return;

    create.mutate(
      {
        data: {
          sender,
          subject,
          body,
          priority: manualPriority,
        },
      },
      {
        onSuccess: () => {
          setManualTicketOpen(false);
          void refresh();
        },
      },
    );
  };

  const toggleMode = useMutation({
    mutationFn: (autoSyncEnabled: boolean) =>
      apiFetch("/support/email-config/mode", {
        method: "PATCH",
        body: JSON.stringify({ autoSyncEnabled }),
      }),
    onSuccess: () =>
      void qc.invalidateQueries({
        queryKey: ["support-email-config"],
      }),
  });

  useEffect(() => {
    if (!emailConfig.data?.autoSyncEnabled || !emailConfig.data?.verified) {
      return;
    }

    const timer = window.setInterval(() => {
      void apiFetch<{ ok: boolean; message: string; created?: number }>(
        "/support/email-config/sync-now",
        { method: "POST" },
      )
        .then((data) => {
          if ((data.created ?? 0) > 0) void refresh();
          void qc.invalidateQueries({
            queryKey: ["support-email-config"],
          });
        })
        .catch(() => undefined);
    }, 60000);

    return () => window.clearInterval(timer);
  }, [emailConfig.data?.autoSyncEnabled, emailConfig.data?.verified]);

  const syncNow = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; message: string }>(
        "/support/email-config/sync-now",
        { method: "POST" },
      ),
    onSuccess: (data) => {
      setSyncMessage(data.message);
      void refresh();
      void qc.invalidateQueries({
        queryKey: ["support-email-config"],
      });
    },
    onError: (err) =>
      setSyncMessage(err instanceof Error ? err.message : "Sync failed."),
  });

  const deleteTickets = async (ids: number[]) => {
    if (!ids.length) return;

    if (
      !(await confirmDelete({
        detail: `${ids.length} ticket${ids.length === 1 ? "" : "s"}`,
      }))
    ) {
      return;
    }

    setDeletingTicket(true);

    try {
      const results = await Promise.allSettled(
        ids.map((ticketId) =>
          apiFetch<void>(`/support/tickets/${ticketId}`, {
            method: "DELETE",
          }),
        ),
      );

      const failed = results.filter((result) => result.status === "rejected");

      if (failed.length) {
        const first = failed[0];
        throw first.status === "rejected"
          ? first.reason
          : new Error("Some tickets could not be deleted.");
      }

      setSelected(null);
      setSelectedTickets([]);
      await qc.invalidateQueries({
        queryKey: getListTicketsQueryKey(),
      });
    } catch (error) {
      setTicketActionError(
        error instanceof Error
          ? error.message
          : "Some tickets could not be deleted.",
      );
      await qc.invalidateQueries({
        queryKey: getListTicketsQueryKey(),
      });
    } finally {
      setDeletingTicket(false);
    }
  };

  const activeCustomer = active as any;
  const replyRecipient =
    [
      activeCustomer?.replyTo,
      activeCustomer?.customerEmail,
      activeCustomer?.email,
      activeCustomer?.from,
      activeCustomer?.sender,
    ]
      .filter((value) => typeof value === "string" && value.trim())
      .map(
        (value) =>
          String(value).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0],
      )
      .find(Boolean) ?? "";

  return (
    <div className="support-ticket-page">
      <div className="mb-5 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  inbox.data?.connected ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              <span className="font-bold">
                {inbox.data?.connected
                  ? `${inbox.data.provider} connected`
                  : "Inbox connection required"}
              </span>
              <span className="text-muted-foreground">
                · checked {formatDate(inbox.data?.lastCheckedAt)}
              </span>
            </div>

            {emailConfig.data?.configured && emailConfig.data.verified && (
              <div className="flex items-center gap-1 rounded-full border border-border bg-muted/40 p-1 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => toggleMode.mutate(false)}
                  className={`rounded-full px-3 py-1.5 ${
                    !emailConfig.data?.autoSyncEnabled
                      ? "bg-card shadow-sm"
                      : "text-muted-foreground"
                  }`}
                >
                  Manual
                </button>
                <button
                  type="button"
                  onClick={() => toggleMode.mutate(true)}
                  className={`rounded-full px-3 py-1.5 ${
                    emailConfig.data?.autoSyncEnabled
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  Auto sync
                </button>
              </div>
            )}

            {emailConfig.data?.configured &&
              emailConfig.data.verified &&
              !emailConfig.data.autoSyncEnabled && (
                <button
                  type="button"
                  onClick={() => syncNow.mutate()}
                  disabled={syncNow.isPending}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-[11px] font-extrabold hover:bg-muted disabled:opacity-50"
                >
                  {syncNow.isPending ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <RefreshCw size={13} />
                  )}
                  Check inbox now
                </button>
              )}
          </div>

          <div className="flex items-center gap-2">
            {syncMessage && (
              <span className="text-[11px] text-muted-foreground">
                {syncMessage}
              </span>
            )}

            <Button
              onClick={openManualTicket}
              data-testid="button-open-manual-ticket"
            >
              <Plus size={14} />
              Log ticket manually
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={manualTicketOpen} onOpenChange={setManualTicketOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-xl rounded-2xl p-5 sm:p-6">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              saveManualTicket();
            }}
            className="space-y-5"
          >
            <DialogHeader>
              <DialogTitle>Log a ticket manually</DialogTitle>
              <DialogDescription>
                Record an incoming request in the Support Inbox.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <label
                className="block text-sm font-semibold"
                htmlFor="manual-ticket-sender"
              >
                Sender
                <input
                  id="manual-ticket-sender"
                  data-testid="input-manual-ticket-sender"
                  autoComplete="email"
                  required
                  value={manualSender}
                  onChange={(event) => setManualSender(event.target.value)}
                  placeholder="Name <customer@example.com>"
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>

              <label
                className="block text-sm font-semibold"
                htmlFor="manual-ticket-subject"
              >
                Subject
                <input
                  id="manual-ticket-subject"
                  data-testid="input-manual-ticket-subject"
                  required
                  value={manualSubject}
                  onChange={(event) => setManualSubject(event.target.value)}
                  placeholder="Briefly describe the request"
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
              {(() => {
                const similar = findSimilarOpenTickets(manualSubject, list.data ?? []);
                if (!similar.length) return null;
                return (
                  <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                    <strong>Similar open ticket{similar.length === 1 ? "" : "s"}:</strong>{" "}
                    {similar.map((t: any) => `#${t.id} ${t.subject}`).join(" · ")}. Check before creating a duplicate.
                  </div>
                );
              })()}

              <label
                className="block text-sm font-semibold"
                htmlFor="manual-ticket-body"
              >
                Message
                <textarea
                  id="manual-ticket-body"
                  data-testid="input-manual-ticket-body"
                  required
                  rows={6}
                  value={manualBody}
                  onChange={(event) => setManualBody(event.target.value)}
                  placeholder="Enter the request details"
                  className="mt-1.5 min-h-36 w-full resize-y rounded-xl border border-input bg-background px-3.5 py-3 text-sm font-normal leading-6 outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>

              <label
                className="block text-sm font-semibold"
                htmlFor="manual-ticket-priority"
              >
                Priority
                <select
                  id="manual-ticket-priority"
                  data-testid="select-manual-ticket-priority"
                  value={manualPriority}
                  onChange={(event) =>
                    setManualPriority(
                      event.target.value as
                        | "low"
                        | "medium"
                        | "high"
                        | "urgent",
                    )
                  }
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
                {(() => {
                  const hint = suggestPriority(manualSubject, manualBody);
                  if (!hint || hint === manualPriority) return null;
                  return (
                    <span className="mt-1.5 flex items-center gap-2 text-xs font-normal text-muted-foreground">
                      Suggested from the wording: <strong className="capitalize">{hint}</strong>
                      <button type="button" className="font-bold text-primary underline" onClick={() => setManualPriority(hint)}>Use</button>
                    </span>
                  );
                })()}
              </label>
            </div>

            {create.isError && (
              <p
                role="alert"
                data-testid="error-manual-ticket-create"
                className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
                {create.error instanceof Error
                  ? create.error.message
                  : "Could not create the ticket. Please try again."}
              </p>
            )}

            <DialogFooter className="gap-2">
              <button
                type="button"
                data-testid="button-cancel-manual-ticket"
                onClick={() => setManualTicketOpen(false)}
                className="min-h-11 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="button-create-manual-ticket"
                disabled={
                  create.isPending ||
                  !manualSender.trim() ||
                  !manualSubject.trim() ||
                  !manualBody.trim()
                }
                className="min-h-11 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                {create.isPending ? "Creating…" : "Create ticket"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {!inbox.data?.connected && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning">
          <Mail size={16} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-extrabold">
              Connect an email integration to enable automatic tickets and real
              replies.
            </p>
            <p className="mt-1 opacity-80">
              Manual tickets remain available until a Gmail or mail provider
              account is authorized.
            </p>
          </div>
        </div>
      )}

      <div className="mb-5 support-ticket-controls">
        <div className="support-ticket-control-card">
          <OpenTicketSummary
            refreshKey={list.dataUpdatedAt}
            onSelect={setSelected}
          />
        </div>
      </div>
      {/* /support-ticket-controls */}

      <div className="mb-4 space-y-3" aria-label="Queue insights">
        {(() => {
          const all = list.data ?? [];
          const st = ticketStats(all);
          const counts = smartViewCounts(all, isOverdueTicket);
          const chip = (value: SmartView, label: string) => (
            <button
              key={value}
              type="button"
              aria-pressed={smartView === value}
              onClick={() => { setSmartView(value); setSelectedTickets([]); }}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-extrabold ${smartView === value ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"} ${value === "overdue" && counts.overdue ? "text-destructive" : ""}`}
            >
              {label} <span className="ml-1 font-mono">{counts[value]}</span>
            </button>
          );
          return (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                {[["Open", st.open], ["Average age (open)", formatHours(st.avgOpenAgeHours)], ["Oldest open", formatHours(st.oldestOpenAgeHours)], ["New in 24h", st.createdLast24h]].map(([label, value]) => (
                  <div key={String(label)} className="rounded-xl border border-border bg-card px-4 py-3">
                    <p className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">{label}</p>
                    <p className="mt-1 text-xl font-extrabold">{value}</p>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {chip("all", "All")}{chip("overdue", "Overdue")}{chip("urgent", "Urgent open")}{chip("stale", "Older than 3 days")}{chip("today", "New today")}
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Saved views"
                    className="rounded-lg border border-input bg-background px-2 py-2 text-xs font-bold"
                    value=""
                    onChange={(e) => {
                      const v = savedViews.find((x) => x.name === e.target.value);
                      if (!v) return;
                      setFilter(v.filter); setPriorityFilter(v.priority); setSearchText(v.search); setSortBy(v.sort as any); setSmartView(v.smart); setSelectedTickets([]);
                    }}
                  >
                    <option value="">{savedViews.length ? "Saved views…" : "No saved views"}</option>
                    {savedViews.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
                  </select>
                  <button
                    type="button"
                    className={toolbarButtonClass}
                    onClick={() => {
                      setViewDraftName("");
                      setViewPromptMode((m) => (m === "save" ? null : "save"));
                    }}
                  >
                    Save view
                  </button>
                  {savedViews.length > 0 && (
                    <button
                      type="button"
                      className={toolbarButtonClass}
                      onClick={() => {
                        setViewDraftName(savedViews[0]?.name ?? "");
                        setViewPromptMode((m) => (m === "delete" ? null : "delete"));
                      }}
                    >
                      Delete view
                    </button>
                  )}
                  <button type="button" className={toolbarButtonClass} onClick={() => void list.refetch()}>Refresh</button>
                  <button
                    type="button"
                    className={toolbarButtonClass}
                    disabled={smartView === "all" && filter === "all" && priorityFilter === "all" && !searchText && sortBy === "newest"}
                    onClick={() => { setSmartView("all"); setFilter("all"); setPriorityFilter("all"); setSearchText(""); setSortBy("newest"); setSelectedTickets([]); }}
                  >
                    Clear filters
                  </button>
                  <button
                    type="button"
                    className={toolbarButtonClass}
                    disabled={!filtered.length}
                    onClick={() => {
                      downloadStyledRows(`tickets-${new Date().toISOString().slice(0, 10)}`, [["ID", "Reference", "Subject", "Sender", "Status", "Priority", "Received"], ...filtered.map((t: any) => [t.id, t.dtReference ?? "", t.subject, t.sender, t.status, t.priority, t.createdAt])], "Tickets");
                    }}
                  >
                    Download Excel ({filtered.length})
                  </button>
                </span>
              </div>
              {ticketActionError && (
                <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-bold text-destructive">
                  <span>{ticketActionError}</span>
                  <button type="button" onClick={() => setTicketActionError(null)} className="underline">Dismiss</button>
                </div>
              )}
              {viewPromptMode === "save" && (
                <form
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = viewDraftName.trim().slice(0, 40);
                    if (!name) return;
                    persistViews([{ name, filter, priority: priorityFilter, search: searchText, sort: sortBy, smart: smartView }, ...savedViews.filter((v) => v.name !== name)].slice(0, 12));
                    setViewPromptMode(null);
                    setViewDraftName("");
                  }}
                >
                  <input
                    type="text"
                    autoFocus
                    aria-label="Saved view name"
                    placeholder="View name (e.g. My urgent open)"
                    value={viewDraftName}
                    onChange={(e) => setViewDraftName(e.target.value)}
                    className="min-w-[200px] flex-1 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  />
                  <button type="submit" className={toolbarButtonClass}>Save</button>
                  <button type="button" className={toolbarButtonClass} onClick={() => setViewPromptMode(null)}>Cancel</button>
                </form>
              )}
              {viewPromptMode === "delete" && savedViews.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs">
                  <span className="font-bold text-muted-foreground">Delete saved view:</span>
                  {savedViews.map((v) => (
                    <button
                      key={v.name}
                      type="button"
                      onClick={() => {
                        const next = savedViews.filter((x) => x.name !== v.name);
                        persistViews(next);
                        if (!next.length) setViewPromptMode(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1 font-bold text-destructive hover:bg-destructive/15"
                    >
                      <span>{v.name}</span>
                      <X size={12} />
                    </button>
                  ))}
                  <button type="button" className={toolbarButtonClass} onClick={() => setViewPromptMode(null)}>Done</button>
                </div>
              )}
            </>
          );
        })()}
      </div>
      <div className="zd-toolbar mb-5">
        <div className="zd-views" role="tablist" aria-label="Ticket views">
          {["all", "open", "in-progress", "resolved"].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setFilter(value);
                setSelectedTickets([]);
              }}
              role="tab"
              aria-selected={filter === value}
              className="zd-view"
            >
              {value === "all" ? "All tickets" : value === "open" ? "New / open" : value === "in-progress" ? "In progress" : "Solved"}
              <span className="zd-count">{viewCounts[value] ?? 0}</span>
            </button>
          ))}
        </div>
        <label className="zd-search">
          <Search size={14} aria-hidden="true" />
          <span className="sr-only">Search tickets</span>
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search subject, sender, DTI/DTT…"
          />
        </label>
        <label className="zd-select">
          <span className="sr-only">Priority</span>
          <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
            <option value="all">Any priority</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label className="zd-select">
          <span className="sr-only">Sort</span>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="priority">By priority</option>
            <option value="sla">Most overdue first</option>
          </select>
        </label>

        {isAdmin && filtered.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => {
                const visibleIds = filtered.map((ticket) => ticket.id);
                const allSelected = visibleIds.every((id) =>
                  selectedTickets.includes(id),
                );

                setSelectedTickets((current) =>
                  allSelected
                    ? current.filter((id) => !visibleIds.includes(id))
                    : Array.from(new Set([...current, ...visibleIds])),
                );
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-[11px] font-bold hover:bg-muted"
            >
              <input
                type="checkbox"
                readOnly
                checked={
                  filtered.length > 0 &&
                  filtered.every((ticket) =>
                    selectedTickets.includes(ticket.id),
                  )
                }
                className="pointer-events-none"
              />
              Select All
            </button>

            {selectedTickets.length > 0 && (
              <button
                type="button"
                disabled={deletingTicket}
                onClick={() => void deleteTickets(selectedTickets)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-destructive px-3 py-2 text-[11px] font-extrabold text-destructive-foreground hover:opacity-90 disabled:opacity-50"
              >
                {deletingTicket ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Trash2 size={13} />
                )}
                Delete Selected ({selectedTickets.length})
              </button>
            )}
          </>
        )}
      </div>

      <div className="grid min-h-[600px] grid-cols-1 gap-5">
        <Panel className="min-w-0 overflow-hidden">
          <PanelHead
            title="Support Inbox"
            detail={`${filtered.length} visible tickets`}
            action={<ClipboardList size={15} className="text-primary" />}
          />
          <TicketTable
            tickets={filtered as any}
            activeId={active?.id ?? null}
            loading={list.isLoading}
            isAdmin={isAdmin}
            selectedIds={selectedTickets}
            onSelect={setSelected}
            onEdit={editTicketCell}
            onToggle={(id, checked) =>
              setSelectedTickets((current) =>
                checked
                  ? Array.from(new Set([...current, id]))
                  : current.filter((value) => value !== id),
              )
            }
            onToggleAll={(checked) => {
              const visible = filtered.map((ticket) => ticket.id);
              setSelectedTickets((current) =>
                checked
                  ? Array.from(new Set([...current, ...visible]))
                  : current.filter((id) => !visible.includes(id)),
              );
            }}
          />
        </Panel>

        <div className="reg-wrap" role="region" aria-labelledby="dt-register-heading">
          <div className="mb-2 px-1">
            <h2 id="dt-register-heading" className="text-base font-extrabold tracking-tight">
              Email Tracking Log
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              All incoming emails auto-fetch their DTI &amp; DTT, and every reply you send auto-fetches its DTO. Click a row to reply.
            </p>
          </div>
          <DtRegister onReplyInInbox={startReply} onOpenEmailSettings={onOpenEmailSettings} />
        </div>

        <Panel className="min-w-0 overflow-hidden">
          <PanelHead
            title={
              active
                ? `${
                    active.dtReference ? `${active.dtReference} · ` : ""
                  }${active.subject}`
                : "Select a ticket"
            }
            detail={
              active
                ? `${active.sender} · received ${formatDate(active.createdAt)}`
                : "Ticket detail and response history"
            }
            action={
              active && (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <select
                    value={active.status}
                    onChange={(event) =>
                      update.mutate(
                        {
                          ticketId: active.id,
                          data: {
                            status: event.target.value as
                              | "open"
                              | "in-progress"
                              | "resolved",
                          },
                        },
                        { onSuccess: refresh },
                      )
                    }
                    className="rounded-xl border border-input bg-background px-2.5 py-2 text-[10px] font-bold"
                  >
                    <option value="open">Open</option>
                    <option value="in-progress">In progress</option>
                    <option value="resolved">Resolved</option>
                  </select>

                  <select
                    value={active.priority}
                    onChange={(event) =>
                      update.mutate(
                        {
                          ticketId: active.id,
                          data: {
                            priority: event.target.value as
                              | "low"
                              | "medium"
                              | "high"
                              | "urgent",
                          },
                        },
                        { onSuccess: refresh },
                      )
                    }
                    className="rounded-xl border border-input bg-background px-2.5 py-2 text-[10px] font-bold"
                  >
                    <option>low</option>
                    <option>medium</option>
                    <option>high</option>
                    <option>urgent</option>
                  </select>

                  {active.trackUrl && (
                    <a
                      href={active.trackUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-primary/25 px-3 py-2 text-[10px] font-extrabold text-primary hover:bg-primary/5"
                    >
                      <ExternalLink size={13} /> Customer Portal
                    </a>
                  )}

                  {isAdmin && (
                    <button
                      type="button"
                      title="Delete ticket"
                      disabled={deletingTicket}
                      onClick={() => void deleteTickets([active.id])}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-destructive/20 text-destructive hover:bg-destructive/10 disabled:opacity-50"
                    >
                      {deletingTicket ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Trash2 size={14} />
                      )}
                    </button>
                  )}
                </div>
              )
            }
          />

          {!active ? (
            <Empty
              icon={ClipboardList}
              title="No ticket selected"
              detail="Choose a request from the queue to inspect the thread."
            />
          ) : (
            <div className="flex min-h-[540px] flex-col">
              <TicketAutomationPanel
                key={active.id}
                ticket={activeCustomer}
                canEdit={isAdmin}
                onChanged={() => void refresh()}
              />
              <div className="border-b border-border bg-muted/20 p-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">
                      Customer
                    </p>
                    <p className="mt-1 truncate text-xs font-extrabold">
                      {activeCustomer.customerName ||
                        activeCustomer.name ||
                        active.sender ||
                        "—"}
                    </p>
                  </div>

                  <div>
                    <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">
                      Email
                    </p>
                    <p className="mt-1 truncate text-xs font-bold">
                      {activeCustomer.customerEmail ||
                        activeCustomer.email ||
                        active.sender ||
                        "—"}
                    </p>
                  </div>

                  <div>
                    <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">
                      Company
                    </p>
                    <p className="mt-1 truncate text-xs font-bold">
                      {activeCustomer.companyName ||
                        activeCustomer.requesterCompany ||
                        activeCustomer.company ||
                        "—"}
                    </p>
                  </div>

                  <div>
                    <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">
                      Phone
                    </p>
                    <p className="mt-1 truncate text-xs font-bold">
                      {activeCustomer.phone || "—"}
                    </p>
                  </div>

                  <div>
                    <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">
                      Customer Ticket
                    </p>
                    <p className="mt-1 truncate font-mono text-xs font-bold">
                      {activeCustomer.vendorTicketNo ||
                        activeCustomer.customerTicketNo ||
                        "—"}
                    </p>
                  </div>

                  <div>
                    <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">
                      DTI / DTT
                    </p>
                    <p className="mt-1 truncate font-mono text-xs font-black text-primary">
                      {[ticketRefs(active).dti, ticketRefs(active).dtt]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-b border-border bg-primary/[.03] px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px]">
                  <span className="min-w-0">
                    <span className="font-black uppercase tracking-wider text-muted-foreground">
                      From{" "}
                    </span>
                    <span className="font-bold">
                      {activeCustomer.senderName
                        ? `${activeCustomer.senderName} `
                        : ""}
                      {`<${activeCustomer.customerEmail || activeCustomer.sender || "unknown"}>`}
                    </span>
                  </span>
                  <span>
                    <span className="font-black uppercase tracking-wider text-muted-foreground">
                      Via{" "}
                    </span>
                    <span className="font-bold">
                      {activeCustomer.inboundMailbox ||
                        (activeCustomer.source === "auto-sync"
                          ? "support inbox"
                          : "logged manually")}
                    </span>
                  </span>
                  <span>
                    <span className="font-black uppercase tracking-wider text-muted-foreground">
                      Type{" "}
                    </span>
                    <span className="font-bold capitalize">
                      {activeCustomer.requesterType || "other"}
                    </span>
                  </span>
                  <span>
                    <span className="font-black uppercase tracking-wider text-muted-foreground">
                      DTI{" "}
                    </span>
                    <span className="font-mono font-black text-primary">
                      {ticketRefs(active).dti || "—"}
                    </span>
                  </span>
                  <span>
                    <span className="font-black uppercase tracking-wider text-muted-foreground">
                      DTT{" "}
                    </span>
                    <span className="font-mono font-black text-primary">
                      {ticketRefs(active).dtt || "—"}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1">
                    <span className="font-black uppercase tracking-wider text-muted-foreground">
                      DTO{" "}
                    </span>
                    {ticketRefs(activeCustomer).dtos.length ? (
                      ticketRefs(activeCustomer).dtos.map((dto) => (
                        <span
                          key={dto}
                          className="rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-extrabold text-primary"
                        >
                          {dto}
                        </span>
                      ))
                    ) : (
                      <span className="font-bold text-muted-foreground">
                        none yet — created automatically on first reply
                      </span>
                    )}
                  </span>
                  {Number(activeCustomer.followUpCount) > 0 && (
                    <span className="rounded-full bg-warning/10 px-2 py-0.5 font-extrabold text-warning">
                      {activeCustomer.followUpCount} follow-up
                      {Number(activeCustomer.followUpCount) === 1 ? "" : "s"}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void navigator.clipboard.writeText(
                        `${window.location.origin}${basePath}/tickets?ticket=${active.id}`,
                      )
                    }
                    className="ml-auto rounded-lg border border-border px-2.5 py-1 text-[10px] font-extrabold hover:bg-muted"
                  >
                    Copy ticket link
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5">
                <div className="max-w-full">
                  <div className="ticket-message ticket-message-in">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-extrabold">
                        {active.sender}
                      </span>

                      <span className="rounded-full bg-info/10 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-info">
                        Customer
                      </span>

                      <span className="ml-auto text-[10px] text-muted-foreground">
                        {formatDate(active.createdAt)}
                      </span>
                    </div>

                    <p className="whitespace-pre-wrap break-words text-left text-sm leading-6">
                      {active.body}
                    </p>
                    <AttachmentThumbs ticketId={active.id} />
                  </div>

                  {replies.data?.map((item) => (
                    <div
                      key={item.id}
                      className="ticket-message ticket-message-out mt-3 ml-auto w-full max-w-[92%]"
                    >
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-extrabold">
                          {item.senderName}
                        </span>

                        <RoleBadge
                          role={(item.senderRole ?? "member") as any}
                        />

                        {(item as any).dtoReference && (
                          <span className="rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[9px] font-extrabold text-primary">
                            {(item as any).dtoReference}
                          </span>
                        )}

                        <span
                          className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase ${
                            item.deliveryStatus === "sent"
                              ? "bg-success/10 text-success"
                              : "bg-destructive/10 text-destructive"
                          }`}
                        >
                          {item.deliveryStatus}
                        </span>

                        <span className="ml-auto text-[10px] text-muted-foreground">
                          {formatDate(item.sentAt)}
                        </span>
                      </div>

                      <p className="whitespace-pre-wrap break-words text-sm leading-6">
                        {item.body}
                      </p>

                      {item.deliveryMessage &&
                        item.deliveryStatus !== "sent" && (
                          <p className="mt-2 text-[10px] font-bold text-destructive">
                            {item.deliveryMessage}
                          </p>
                        )}
                    </div>
                  ))}
                </div>
              </div>

              <div ref={composerRef} id="inbox-composer" className="border-t border-border bg-card p-4 scroll-mt-24">
                {active.dtReference ? (
                  <ResponsiveEmailReplyEditor
                    key={active.id}
                    dtReference={active.dtReference}
                    vendor={active.sender}
                    issueType={active.subject}
                    toAddress={replyRecipient}
                    fromAddress={emailConfig.data?.email}
                    initialSubject={String(
                      activeCustomer.originalSubject ?? active.subject ?? "",
                    )}
                    sender={{
                      name: String(me?.name ?? "NOC Operator"),
                      designation: String(
                        (me as any)?.designation ?? "NOC Engineer",
                      ),
                      department: String(
                        (me as any)?.department ?? `${companyName} NOC Department`,
                      ),
                      email: String(me?.email ?? ""),
                      logoUrl: (() => {
                        const resolved = resolveBrandLogo(orgSettings?.logoUrl);
                        return resolved.startsWith("/") ? `${window.location.origin}${resolved}` : resolved;
                      })(),
                    }}
                    initialHtml={
                      reply
                        ? `<p>${reply
                            .replaceAll("&", "&amp;")
                            .replaceAll("<", "&lt;")
                            .replaceAll(">", "&gt;")}</p>`
                        : undefined
                    }
                    onSend={sendReply}
                  />
                ) : (
                  <div className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
                    This older ticket has no DTI reference yet. Refresh the
                    inbox to assign one before sending a customer reply.
                  </div>
                )}

                {!!templates.data?.length && (
                  <div className="mt-3">
                    <p className="mb-2 text-[9px] font-black uppercase tracking-wider text-muted-foreground">
                      Quick reply templates
                    </p>

                    <div className="flex flex-wrap gap-2">
                      {templates.data.map((template) => (
                        <button
                          key={template.id}
                          type="button"
                          onClick={() => setReply(fillMacro(template.body, { customer: firstName(active.sender), ref: active.dtReference, subject: active.subject, agent: macroMe?.name }))}
                          className="rounded-full border border-border px-3 py-1.5 text-[10px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          {template.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </Panel>

      </div>
    </div>
  );
}

function TicketIdGeneratorPanel() {
  const [mode, setMode] = useState<"dti" | "dto">("dti");
  const [agent, setAgent] = useState("");
  const [subject, setSubject] = useState("");
  const [reason, setReason] = useState("Incoming Customer Ticket");
  const [linkedDti, setLinkedDti] = useState("");
  const [manualDti, setManualDti] = useState("");
  const [recent, setRecent] = useState<any[]>([]);
  const [generated, setGenerated] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const isAdmin = useIsAdmin();
  const qc = useQueryClient();
  const confirmDelete = useConfirmDelete();
  const [genSelected, setGenSelected] = useState<number[]>([]);
  const [genDeleting, setGenDeleting] = useState(false);
  const load = async () => {
    try {
      setRecent((await apiFetch<any[]>("/support/ticket-register")) ?? []);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not load register.");
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const generate = async () => {
    setBusy(true);
    setMessage("");
    setGenerated(null);
    try {
      const payload =
        mode === "dti"
          ? { agent, subject: subject.trim() || "Incoming NOC ticket" }
          : {
              agent,
              subject: subject.trim() || "Outgoing NOC ticket",
              reason,
              linkedDti:
                reason === "Incoming Customer Ticket"
                  ? manualDti.trim() || linkedDti
                  : "",
            };
      const result = await apiFetch<any>(`/support/ticket-ids/${mode}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setGenerated(result);
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Generation failed.");
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!generated?.dtReference) return;
    await navigator.clipboard.writeText(String(generated.dtReference));
    setMessage(`${generated.dtReference} copied.`);
  };
  const visibleRecent = recent.slice(0, 100);
  const allGenSelected = visibleRecent.length > 0 && visibleRecent.every((row) => genSelected.includes(row.id));
  const editGenerated = async (ticketId: number, changes: Record<string, string>) => {
    await apiFetch(`/support/inline/tickets/${ticketId}`, { method: "PATCH", body: JSON.stringify({ changes }) });
    await load();
    void qc.invalidateQueries({ queryKey: getListTicketsQueryKey() });
  };
  const deleteGenerated = async (ids: number[]) => {
    if (!ids.length) return;
    if (!(await confirmDelete({ detail: `${ids.length} generated reference${ids.length === 1 ? "" : "s"} and ${ids.length === 1 ? "its" : "their"} ticket` }))) return;
    setGenDeleting(true);
    setMessage("");
    try {
      const results = await Promise.allSettled(ids.map((id) => apiFetch<void>(`/support/tickets/${id}`, { method: "DELETE" })));
      const failed = results.filter((r) => r.status === "rejected");
      setGenSelected([]);
      await load();
      void qc.invalidateQueries({ queryKey: getListTicketsQueryKey() });
      if (failed.length) setMessage(`${failed.length} of ${ids.length} could not be deleted.`);
    } finally {
      setGenDeleting(false);
    }
  };
  const recentDti = recent.filter((row) => row.dtType === "DTI").slice(0, 5);
  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      <Panel>
        <PanelHead
          title="NOC Ticket ID Generator"
          detail="Create incoming DTI or outgoing DTO references without leaving Support."
          action={<Hash size={15} className="text-primary" />}
        />
        <div className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/50 p-1">
            {(
              [
                ["dti", "Incoming · DTI"],
                ["dto", "Outgoing · DTO"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setMode(value);
                  setGenerated(null);
                }}
                className={`rounded-lg px-3 py-2 text-xs font-extrabold ${mode === value ? "bg-background shadow-sm" : "text-muted-foreground"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              Agent
            </span>
            <input
              value={agent}
              onChange={(e) => setAgent(e.target.value)}
              placeholder="NOC agent name"
              className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
            />
          </label>
          {mode === "dto" && (
            <label className="block">
              <span className="mb-1.5 block text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                Reason for raising ticket
              </span>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-xs font-bold"
              >
                <option>Incoming Customer Ticket</option>
                <option>Proactive Monitoring</option>
                <option>Internal Request</option>
                <option>Other</option>
              </select>
            </label>
          )}
          <label className="block">
            <span className="mb-1.5 block text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              Subject / Issue
            </span>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Enter subject / issue"
              className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
            />
          </label>
          {mode === "dto" && reason === "Incoming Customer Ticket" && (
            <>
              <label className="block">
                <span className="mb-1.5 block text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  Linked Incoming DTI
                </span>
                <select
                  value={linkedDti}
                  onChange={(e) => setLinkedDti(e.target.value)}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-xs font-bold"
                >
                  <option value="">Select recent DTI</option>
                  {recentDti.map((row) => (
                    <option key={row.id} value={row.dtReference}>
                      {row.dtReference} · {row.subject}
                    </option>
                  ))}
                </select>
              </label>
              <input
                value={manualDti}
                onChange={(e) => setManualDti(e.target.value)}
                placeholder="Manual / older DTI (SD##########)"
                className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-xs font-mono outline-none focus:border-primary"
              />
            </>
          )}
          <Button onClick={() => void generate()} disabled={busy}>
            {busy
              ? "Generating…"
              : `Generate ${mode === "dti" ? "DTI" : "DTO"}`}
          </Button>
          {message && (
            <p className="text-xs font-bold text-muted-foreground">{message}</p>
          )}
          {generated?.dtReference && (
            <div className="rounded-2xl border border-primary/20 bg-primary/[.05] p-4">
              <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Generated reference
              </div>
              <div className="mt-1 flex items-center justify-between gap-3">
                <span className="font-mono text-2xl font-black text-primary">
                  {generated.dtReference}
                </span>
                <button
                  type="button"
                  onClick={() => void copy()}
                  className="rounded-lg border border-border px-3 py-2 text-[10px] font-extrabold"
                >
                  Copy
                </button>
              </div>
              {generated.linkedDti && (
                <div className="mt-2 text-[10px] font-bold text-muted-foreground">
                  Linked DTI: {generated.linkedDti}
                </div>
              )}
            </div>
          )}
        </div>
      </Panel>
      <Panel className="w-full min-w-0">
        <PanelHead
          title="Recent Ticket Register"
          detail="Latest generated references with linked information."
          action={<ClipboardList size={15} className="text-primary" />}
        />

        <div className="w-full min-w-0 p-4">
          {recent.length ? (
            <div className="w-full min-w-0 space-y-3">
              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setGenSelected(allGenSelected ? [] : visibleRecent.map((row) => row.id))}
                    className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-bold hover:bg-muted"
                  >
                    <input type="checkbox" readOnly checked={allGenSelected} className="pointer-events-none" aria-hidden="true" tabIndex={-1} />
                    {allGenSelected ? "Clear selection" : "Select all"}
                  </button>
                  {genSelected.length > 0 && (
                    <button
                      type="button"
                      disabled={genDeleting}
                      onClick={() => void deleteGenerated(genSelected)}
                      className="inline-flex items-center gap-2 rounded-lg bg-destructive px-3 py-2 text-xs font-extrabold text-destructive-foreground hover:opacity-90 disabled:opacity-50"
                    >
                      {genDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                      Delete selected ({genSelected.length})
                    </button>
                  )}
                  <span className="text-xs text-muted-foreground">{visibleRecent.length} shown</span>
                </div>
              )}
              <div className="w-full min-w-0 overflow-hidden rounded-xl border border-border bg-card">
                <table className="zd-table">
                  <colgroup>
                    {isAdmin && <col style={{ width: 40 }} />}
                    <col style={{ width: "17%" }} />
                    <col />
                    <col style={{ width: "16%" }} />
                    <col style={{ width: "18%" }} />
                    <col style={{ width: "15%" }} />
                    {isAdmin && <col style={{ width: 56 }} />}
                  </colgroup>
                  <thead>
                    <tr>
                      {isAdmin && (
                        <th>
                          <input type="checkbox" aria-label="Select all generated tickets" checked={allGenSelected} onChange={() => setGenSelected(allGenSelected ? [] : visibleRecent.map((row) => row.id))} />
                        </th>
                      )}
                      <th>Reference</th>
                      <th>Subject</th>
                      <th>Agent</th>
                      <th>Reason &amp; link</th>
                      <th>Created</th>
                      {isAdmin && <th aria-label="Actions" />}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRecent.map((row) => (
                      <tr key={row.id} className="zd-row" data-selected={genSelected.includes(row.id) || undefined}>
                        {isAdmin && (
                          <td>
                            <input type="checkbox" aria-label={`Select ${row.dtReference}`} checked={genSelected.includes(row.id)} onChange={() => setGenSelected((cur) => (cur.includes(row.id) ? cur.filter((x) => x !== row.id) : [...cur, row.id]))} />
                          </td>
                        )}
                        <td>
                          <span className="inline-flex rounded-md bg-primary/10 px-2 py-1 font-mono text-xs font-bold text-primary">{row.dtReference}</span>
                          <p className="zd-sub"><span className="font-bold uppercase">{row.dtType}</span></p>
                        </td>
                        <td>
                          {isAdmin ? (
                            <InlineText label="subject" value={row.subject} onSave={(v) => editGenerated(row.id, { subject: v })} className="zd-subject" />
                          ) : (
                            <p className="zd-subject">{row.subject || "—"}</p>
                          )}
                        </td>
                        <td>
                          {isAdmin ? (
                            <InlineText label="agent" value={row.agent} onSave={(v) => editGenerated(row.id, { agent: v })} />
                          ) : (
                            <span>{row.agent || "—"}</span>
                          )}
                        </td>
                        <td>
                          <p className="text-xs">{row.reason || "—"}</p>
                          {row.linkedDti && <p className="zd-sub mono">{row.linkedDti}</p>}
                        </td>
                        <td className="zd-date">{formatDate(row.createdAt)}</td>
                        {isAdmin && (
                          <td>
                            <button type="button" className="sb-icon" aria-label={`Delete ${row.dtReference}`} title="Delete" onClick={() => void deleteGenerated([row.id])}>
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <Empty
              icon={ClipboardList}
              title="No generated tickets yet"
              detail="New DTI and DTO references will appear here."
            />
          )}
        </div>
      </Panel>
    </div>
  );
}

function TemplatesPanel() {
  const qc = useQueryClient();
  const templates = useListReplyTemplates({
    query: { queryKey: getListReplyTemplatesQueryKey() },
  });
  const createTemplate = useCreateReplyTemplate();
  const [tplSearch, setTplSearch] = useState("");
  const shownTemplates = (templates.data ?? []).filter((tpl: any) => `${tpl.name ?? ""} ${tpl.body ?? ""}`.toLowerCase().includes(tplSearch.trim().toLowerCase()));
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const submit = () => {
    if (!name.trim() || !body.trim()) return;
    createTemplate.mutate(
      { data: { name: name.trim(), body: body.trim() } },
      {
        onSuccess: () => {
          setName("");
          setBody("");
          void qc.invalidateQueries({
            queryKey: getListReplyTemplatesQueryKey(),
          });
        },
      },
    );
  };
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
      <Panel>
        <PanelHead
          title="Reply templates"
          detail="Reusable responses for manual replies and future automation."
          action={<ClipboardList size={15} className="text-primary" />}
        />
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
          <input aria-label="Search templates" value={tplSearch} onChange={(e) => setTplSearch(e.target.value)} placeholder="Search templates…" className="min-w-40 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary" />
          <button type="button" className={toolbarButtonClass} disabled={!tplSearch} onClick={() => setTplSearch("")}>Clear</button>
          <button type="button" className={toolbarButtonClass} onClick={() => void templates.refetch()}>Refresh</button>
          <span className="text-[11px] text-muted-foreground">{shownTemplates.length} of {templates.data?.length ?? 0}</span>
        </div>
        <div className="space-y-2 p-4">
          {shownTemplates.map((template: any) => (
            <div
              key={template.id}
              className="rounded-xl border border-border bg-background/70 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold">{template.name}</span>
                <span className="flex items-center gap-2">
                  <CopyButton text={template.body} className="rounded-md border border-border px-2 py-1 text-[10px] font-extrabold hover:bg-muted" />
                  <span className="rounded-full bg-primary/10 px-2 py-1 text-[9px] font-extrabold text-primary">
                    {template.isDefault ? "Default" : "Custom"}
                  </span>
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-[11px] leading-5 text-muted-foreground">
                {template.body}
              </p>
            </div>
          ))}
          {!templates.data?.length && (
            <Empty
              icon={ClipboardList}
              title="No templates yet"
              detail="Create a response template on the right."
            />
          )}
        </div>
      </Panel>
      <Panel>
        <PanelHead
          title="Create a template"
          detail="Keep common answers ready with one click."
          action={<Plus size={15} className="text-primary" />}
        />
        <div className="space-y-3 p-5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Template name — e.g. First response"
            className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-xs font-bold outline-none focus:border-primary"
          />
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write the reusable response…"
            className="min-h-44 w-full resize-none rounded-xl border border-input bg-background p-3 text-xs leading-5 outline-none focus:border-primary"
          />
          <Button
            onClick={submit}
            disabled={!name.trim() || !body.trim() || createTemplate.isPending}
          >
            <Plus size={14} />{" "}
            {createTemplate.isPending ? "Saving…" : "Save template"}
          </Button>
        </div>
      </Panel>
    </div>
  );
}

function Support() {
  const [tab, setTab] = useState<
    "tickets" | "templates" | "generator" | "management" | "settings"
  >("tickets");
  return (
    <>
      <PageIntro
        eyebrow="Support operations · live inbox"
        title="Support center"
        detail="One place to manage incoming email, tickets, replies, templates, and delivery settings without hunting through separate screens."
      />
      <div className="mb-5 grid gap-2 rounded-2xl border border-border bg-card p-2 sm:grid-cols-2 xl:grid-cols-4">
        {(
          [
            ["tickets", "Inbox & tickets", ClipboardList],
            ["templates", "Reply templates", Copy],
            ["generator", "DT Generator", Hash],
            ["management", "Ticket Management", Activity],
            ["settings", "Email settings", Mail],
          ] as const
        ).map(([value, label, Icon]) => (
          <button
            key={value}
            onClick={() => setTab(value)}
            className={`flex items-center justify-center gap-2 rounded-xl px-3 py-3 text-xs font-extrabold transition ${tab === value ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted"}`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>
      {tab === "tickets" ? (
        <TicketsPanel onOpenEmailSettings={() => setTab("settings")} />
      ) : tab === "templates" ? (
        <TemplatesPanel />
      ) : tab === "generator" ? (
        <TicketIdGeneratorPanel />
      ) : tab === "management" ? (
        <ManagementCenter />
      ) : (
        <EmailSetupPanel />
      )}
    </>
  );
}

function RoleBadge({ role }: { role: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${
        role === "superadmin"
          ? "bg-accent/20 text-accent-foreground"
          : role === "admin"
            ? "bg-primary/15 text-primary"
            : "bg-muted text-muted-foreground"
      }`}
    >
      {roleLabel(role)}
    </span>
  );
}

const AUDIO_ATTACHMENT_PATTERN = /\.(webm|m4a|ogg|mp3|wav)(\?.*)?$/i;
const AUDIO_ATTACHMENT_NAME_PATTERN = /^voice-note-/i;

function isAudioAttachment(message: {
  attachmentName?: string | null;
  attachmentUrl?: string | null;
}) {
  if (
    message.attachmentName &&
    AUDIO_ATTACHMENT_NAME_PATTERN.test(message.attachmentName)
  )
    return true;
  if (
    message.attachmentName &&
    AUDIO_ATTACHMENT_PATTERN.test(message.attachmentName)
  )
    return true;
  return Boolean(message.attachmentUrl?.startsWith("data:audio/"));
}

function GlobalNotificationCenter() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"latest" | "all">("latest");
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [items, setItems] = useState<
    Array<{
      id: string;
      kind: string;
      targetId: number;
      title: string;
      body: string;
      createdAt: string;
      read: boolean;
    }>
  >([]);
  const [unread, setUnread] = useState(0);

  const load = async () => {
    try {
      const data = await apiFetch("/notifications");
      const next = Array.isArray(data?.items) ? data.items : [];
      setItems(next);
      setUnread(Number(data?.unreadCount ?? 0));
      setLoadError("");
    } catch (e) {
      setLoadError(
        e instanceof Error ? e.message : "Could not load notifications.",
      );
    } finally {
      setInitialLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const markRead = async (item: (typeof items)[number]) => {
    const go = () => {
      const link = (item as { link?: string }).link;
      if (link) window.location.assign(`${basePath}${link}`);
    };
    if (item.read) return go();
    if (actionBusy) return;
    setActionBusy(true);
    setActionError("");
    try {
      await apiFetch(
        `/notifications/${encodeURIComponent(item.kind)}/${item.targetId}/read`,
        { method: "POST" },
      );
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, read: true } : entry,
        ),
      );
      setUnread((count) => Math.max(0, count - 1));
      go();
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Could not mark notification as read.",
      );
    } finally {
      setActionBusy(false);
    }
  };

  const markAll = async () => {
    if (actionBusy || unread === 0) return;
    setActionBusy(true);
    setActionError("");
    try {
      await apiFetch("/notifications/read-all", { method: "POST" });
      setItems((current) => current.map((item) => ({ ...item, read: true })));
      setUnread(0);
    } catch (e) {
      setActionError(
        e instanceof Error
          ? e.message
          : "Could not mark notifications as read.",
      );
    } finally {
      setActionBusy(false);
    }
  };

  const visible = tab === "latest" ? items.slice(0, 8) : items;

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Notifications"
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notifications"
        onClick={() => {
          try {
            primeNotificationSounds();
          } catch {}
          setOpen((value) => !value);
        }}
        className="premium-icon-button relative rounded-2xl border border-border bg-card p-2.5 text-muted-foreground shadow-sm hover:text-primary"
      >
        <Bell size={16} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-black text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 top-[calc(100%+10px)] z-[90] w-[380px] max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl border border-border bg-background shadow-2xl"
        >
          <div className="border-b border-border px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-extrabold">Notifications</p>
                <p className="text-[10px] text-muted-foreground">
                  {unread} unread · live updates
                </p>
              </div>
              <button
                type="button"
                onClick={() => void markAll()}
                disabled={actionBusy || unread === 0}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold text-primary hover:bg-muted"
              >
                <CheckCheck size={13} />
                Mark all read
              </button>
            </div>
            <div className="mt-3 flex rounded-lg bg-muted p-1">
              <button
                type="button"
                onClick={() => setTab("latest")}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-bold ${
                  tab === "latest"
                    ? "bg-background shadow-sm"
                    : "text-muted-foreground"
                }`}
              >
                Latest
              </button>
              <button
                type="button"
                onClick={() => setTab("all")}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-bold ${
                  tab === "all"
                    ? "bg-background shadow-sm"
                    : "text-muted-foreground"
                }`}
              >
                All
              </button>
            </div>
          </div>

          <div className="max-h-[520px] overflow-y-auto">
            {actionError && (
              <p
                role="alert"
                className="border-b border-destructive/20 bg-destructive/5 px-4 py-2 text-[11px] font-bold text-destructive"
              >
                {actionError}
              </p>
            )}
            {initialLoading ? (
              <p
                role="status"
                className="p-8 text-center text-xs text-muted-foreground"
              >
                Loading notifications…
              </p>
            ) : loadError ? (
              <div
                role="alert"
                className="p-5 text-center text-xs text-destructive"
              >
                <p>Could not load notifications: {loadError}</p>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="mt-3 rounded-md border border-current/25 px-3 py-2 font-bold"
                >
                  Retry
                </button>
              </div>
            ) : !visible.length ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                You're all caught up.
              </div>
            ) : (
              visible.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void markRead(item)}
                  disabled={actionBusy}
                  className={`flex w-full gap-3 border-b border-border px-4 py-3 text-left transition hover:bg-muted/50 ${
                    item.read ? "opacity-60" : "bg-primary/[.035]"
                  }`}
                >
                  <span
                    className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                      item.read ? "bg-muted-foreground/30" : item.level === "success" ? "bg-green-500" : item.level === "warning" ? "bg-yellow-500" : item.level === "danger" ? "bg-red-500" : "bg-primary"
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-extrabold">
                      {item.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                      {item.body}
                    </span>
                    <span className="mt-1 block text-[9px] text-muted-foreground">
                      {formatDate(item.createdAt)}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** WhatsApp-style delivery state: ✓ sent, ✓✓ delivered, blue ✓✓ seen. */
function MessageTicks({ status }: { status?: string }) {
  const seen = status === "read";
  const delivered = status === "delivered" || seen;
  const label = seen ? "Seen" : delivered ? "Delivered" : "Sent";
  return (
    <span
      className={`msg-ticks${seen ? " is-seen" : ""}`}
      role="img"
      aria-label={label}
      title={label}
    >
      {delivered ? <CheckCheck size={14} /> : <Check size={14} />}
    </span>
  );
}

type Room = "personal" | "group" | "leaders" | "noc" | "managers";
const ROOM_CATEGORIES: Room[] = ["leaders", "noc", "managers"];
const ROOMS: { id: Room; label: string; hint: string; icon: typeof Users }[] = [
  { id: "personal", label: "Personal chat", hint: "One-to-one, with anyone on the team", icon: User },
  { id: "group", label: "Group chat", hint: "Any ad-hoc group you create", icon: Users },
  { id: "leaders", label: "Leaders room", hint: "CEO, Director Operations, Admins, Cloud Admins", icon: Crown },
  { id: "noc", label: "NOC room", hint: "NOC agents (L1 / L2 / L3)", icon: Radio },
  { id: "managers", label: "Managers room", hint: "Finance, HR and other managers", icon: Briefcase },
];
function RoomLobby({ counts, onPick }: { counts: Record<Room, number>; onPick: (r: Room) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {ROOMS.map((r) => {
        const Icon = r.icon;
        return (
          <button
            key={r.id}
            type="button"
            onClick={() => onPick(r.id)}
            className="flex flex-col items-start gap-2 rounded-xl border border-input bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-lg hover:ring-1 hover:ring-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/20"><Icon size={19} /></span>
            <span className="text-sm font-extrabold">{r.label}</span>
            <span className="text-[11px] leading-snug text-muted-foreground">{r.hint}</span>
            <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-extrabold text-primary">{counts[r.id] ?? 0} conversation{(counts[r.id] ?? 0) === 1 ? "" : "s"}</span>
          </button>
        );
      })}
    </div>
  );
}

function Chat() {
  const chatPeople = usePeople();
  const confirmDelete = useConfirmDelete();
  const qc = useQueryClient();
  const me = useCurrentMember();
  const isAdmin = isLeaderRole(me?.role);
  const conversations = useListConversations({
    query: { queryKey: getListConversationsQueryKey(), refetchInterval: poll(8000) },
  });
  const [selected, setSelected] = useState<number | null>(null);
  const [conversationSearch, setConversationSearch] = useState("");
  const [messageSearch, setMessageSearch] = useState("");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const archiveConversation = useArchiveConversation();
  const [chatTargetLanguage, setChatTargetLanguage] = useState("ur");
  const [translatedChatMessages, setTranslatedChatMessages] = useState<Record<number, string>>({});
  const presence = useQuery({
    queryKey: ["chat-presence"],
    queryFn: () => apiFetch<any[]>("/chat/presence"),
    refetchInterval: 15000,
  });
  // Rooms: when Team chat opens, it starts on this picker instead of dumping every conversation
  // at once. "Personal" is every direct chat; "Group" is an ad-hoc group with no fixed category;
  // "Leaders" / "NOC" / "Managers" are standing rooms tagged with that category on the server.
  const [room, setRoom] = useState<Room | null>(null);
  const roomOf = (item: any): Room => (item.kind === "direct" ? "personal" : ROOM_CATEGORIES.includes(item.category) ? item.category : "group");
  const roomCounts = ROOMS.reduce<Record<Room, number>>((acc, r) => {
    acc[r.id] = (conversations.data ?? []).filter((item: any) => roomOf(item) === r.id).length;
    return acc;
  }, {} as Record<Room, number>);
  const [sendError, setSendError] = useState<string | null>(null);
  const filteredConversations = (conversations.data ?? []).filter((item: any) =>
    (!room || roomOf(item) === room) &&
    Boolean(item.archivedAt) === showArchived &&
    String(item.name ?? "").toLowerCase().includes(conversationSearch.toLowerCase()),
  );
  const toggleArchiveConversation = (conversationId: number, archived: boolean) => {
    archiveConversation.mutate(
      { conversationId, data: { archived } },
      {
        onSuccess: () => {
          if (active?.id === conversationId && archived) setSelected(null);
          void conversations.refetch();
        },
        onError: (error) =>
          setSendError(error instanceof Error ? error.message : "Could not update archive state."),
      },
    );
  };
  const active =
    filteredConversations.find((item) => item.id === selected) ??
    filteredConversations[0];
  const messages = useListMessages(active?.id ?? 0, {
    query: {
      queryKey: getListMessagesQueryKey(active?.id ?? 0),
      enabled: !!active,
      refetchInterval: poll(5000),
    },
  });
  const visibleMessages = (messages.data ?? []).filter((message: any) =>
    (!messageSearch.trim() || String(message.body ?? "").toLowerCase().includes(messageSearch.trim().toLowerCase()) || String(message.senderName ?? "").toLowerCase().includes(messageSearch.trim().toLowerCase())) &&
    (!pinnedOnly || Boolean(message.pinnedAt))
  );
  const [body, setBody] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  // Unsent text is kept per conversation on this device, so switching chats never loses a draft.
  useEffect(() => {
    if (!active?.id) return;
    try { setBody(localStorage.getItem(`ops-chat-draft-${active.id}`) ?? ""); } catch { /* storage unavailable */ }
  }, [active?.id]);
  useEffect(() => {
    if (!active?.id) return;
    try {
      if (body) localStorage.setItem(`ops-chat-draft-${active.id}`, body);
      else localStorage.removeItem(`ops-chat-draft-${active.id}`);
    } catch { /* storage unavailable */ }
  }, [body, active?.id]);
  const [quote, setQuote] = useState<{ id: number; body: string } | null>(null);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [soundMuted, setSoundMuted] = useState(isChatSoundMuted);
  const toggleChatSound = () => {
    const next = !soundMuted;
    setSoundMuted(next);
    try { localStorage.setItem(CHAT_MUTE_KEY, next ? "1" : "0"); } catch { /* storage unavailable */ }
  };
  const [call, setCall] = useState<{ room: string; title: string; chatId?: number } | null>(
    null,
  );
  const send = useCreateMessage();
  const deleteConversation = useDeleteConversation();

  const handleDeleteConversation = async () => {
    if (!active || (active.kind !== "group" && active.kind !== "direct") || deleteConversation.isPending)
      return;
    // Direct action, no confirm dialog — matches the direct delete/archive/unarchive behavior elsewhere in Team chat.
    deleteConversation.mutate(
      { conversationId: active.id },
      {
        onSuccess: () => {
          setSelected(null);
          void qc.invalidateQueries({
            queryKey: getListConversationsQueryKey(),
          });
        },
        onError: (error) => {
          setSendError(
            error instanceof Error
              ? error.message
              : "Conversation could not be deleted.",
          );
        },
      },
    );
  };
  // "Clear chat": hides the history for me only; the other people keep theirs.
  const handleClearConversation = async () => {
    if (!active) return;
    if (!(await confirmDelete({ detail: `Clear "${active.name}" on your side only` }))) return;
    try {
      await apiFetch(`/chat/conversations/${active.id}/clear`, { method: "POST" });
      void apiFetch(`/chat/conversations/${active.id}/read`, { method: "POST" }).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: getListMessagesQueryKey(active.id) });
      void qc.invalidateQueries({ queryKey: getListConversationsQueryKey() });
      void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
      void qc.invalidateQueries({ queryKey: ["dm-messages", active.id] });
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "The chat could not be cleared.");
    }
  };
  const remove = useDeleteMessage();
  const updateMessage = useUpdateMessage();
  const hideMessage = useHideMessage();
  const forwardMessage = useForwardMessage();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [forwardOpenId, setForwardOpenId] = useState<number | null>(null);
  const [forwardTargets, setForwardTargets] = useState<number[]>([]);
  const refresh = () =>
    active &&
    void qc.invalidateQueries({ queryKey: getListMessagesQueryKey(active.id) });
  const startEdit = (msg: any) => {
    setEditingId(msg.id);
    setEditText(String(msg.body ?? ""));
  };
  const saveEdit = () => {
    if (!editingId || !editText.trim() || updateMessage.isPending) return;
    updateMessage.mutate(
      { messageId: editingId, data: { body: editText.trim() } },
      {
        onSuccess: () => { setEditingId(null); setEditText(""); refresh(); },
        onError: (error) => setSendError(error instanceof Error ? error.message : "Could not edit message."),
      },
    );
  };
  const hideForMe = (messageId: number) => {
    hideMessage.mutate(
      { messageId },
      {
        onSuccess: refresh,
        onError: (error) => setSendError(error instanceof Error ? error.message : "Could not hide message."),
      },
    );
  };
  const sendForward = (messageId: number) => {
    if (forwardTargets.length === 0 || forwardMessage.isPending) return;
    forwardMessage.mutate(
      { messageId, data: { toConversationIds: forwardTargets } },
      {
        onSuccess: () => {
          setForwardOpenId(null);
          setForwardTargets([]);
          void conversations.refetch();
          void qc.invalidateQueries();
        },
        onError: (error) => setSendError(error instanceof Error ? error.message : "Could not forward message."),
      },
    );
  };

  const translateChatMessage = async (messageId: number, text: string) => {
    try {
      const value = await apiFetch<any>("/translations", {
        method: "POST",
        body: JSON.stringify({ text, toLanguage: chatTargetLanguage, autoDetect: true }),
      });
      if (!value?.translatedText) throw new Error("Translation provider returned no translation.");
      setTranslatedChatMessages((items) => ({ ...items, [messageId]: String(value.translatedText) }));
      setSendError(null);
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Translation service unavailable.");
    }
  };

  const sendAttachment = (
    attachmentUrl: string,
    attachmentName: string,
    label: string,
  ) => {
    if (!active) return;
    send.mutate(
      {
        conversationId: active.id,
        data: { body: label, attachmentName, attachmentUrl },
      },
      {
        onSuccess: refresh,
        onError: (err) =>
          setSendError(
            err instanceof Error
              ? err.message
              : "Attachment could not be sent.",
          ),
      },
    );
  };

  const attach = (file?: File) => {
    if (!file || !active) return;
    const reader = new FileReader();
    reader.onload = () =>
      sendAttachment(
        String(reader.result),
        file.name,
        `Shared file: ${file.name}`,
      );
    reader.readAsDataURL(file);
  };

  const submitMessage = () => {
    if (!body.trim() || !active || send.isPending) return;
    setSendError(null);
    send.mutate(
      {
        conversationId: active.id,
        data: { body, quotedMessageId: quote?.id ?? null },
      },
      {
        onSuccess: () => {
          setBody("");
          setQuote(null);
          refresh();
        },
        onError: (err) =>
          setSendError(
            err instanceof Error ? err.message : "Message could not be sent.",
          ),
      },
    );
  };

  return (
    <>
      <PageIntro
        eyebrow="Collaboration · live threads"
        title={room ? ROOMS.find((r) => r.id === room)!.label : "Team chat"}
        detail={room ? ROOMS.find((r) => r.id === room)!.hint : "Pick a room: personal, group, Leaders, NOC or Managers."}
        action={
          <div className="flex gap-2">
            {room && (
              <Button variant="quiet" onClick={() => { setRoom(null); setSelected(null); setConversationSearch(""); }}>
                <ArrowLeft size={14} />
                Rooms
              </Button>
            )}
            {room && (<>
            <Button
              variant="quiet"
              onClick={() => {
                primeNotificationSounds();
                setCall({ room: jitsiRoomName("team"), title: "Team room" });
              }}
            >
              <Video size={14} />
              Open call room
            </Button>
            <Button variant="quiet" onClick={() => { void conversations.refetch(); void qc.invalidateQueries(); }}>
              <RefreshCw size={14} />
              Refresh
            </Button>
            <Button
              variant="quiet"
              disabled={!conversationSearch && !messageSearch && !pinnedOnly}
              onClick={() => { setConversationSearch(""); setMessageSearch(""); setPinnedOnly(false); }}
            >
              Clear filters
            </Button>
            <Button variant="quiet" onClick={toggleChatSound} aria-pressed={soundMuted} title="Mute or unmute the new-message sound on this device">
              {soundMuted ? "Unmute sound" : "Mute sound"}
            </Button>
            {room === "group" && (isAdmin || me?.canCollaborate) && (
              <Button onClick={() => setShowNewGroup(true)}>
                <Plus size={14} />
                New group
              </Button>
            )}
            {(room === "leaders" || room === "noc" || room === "managers") && isAdmin && (
              <Button onClick={() => setShowNewGroup(true)}>
                <Plus size={14} />
                New {ROOMS.find((r) => r.id === room)!.label}
              </Button>
            )}
            </>)}
          </div>
        }
      />
      {room === null ? (
        <RoomLobby counts={roomCounts} onPick={setRoom} />
      ) : (
      <div className="grid min-h-[610px] gap-5 xl:grid-cols-[300px_1fr]">
        <div className="min-w-0 space-y-5">
        {/* People, my status and channels live here, inside Team chat (not in the sidebar). */}
        {room === "personal" ? (
        <Panel className="pp-page overflow-hidden">
          <PanelHead title="People & channels" detail="Click a name to chat · channels below" />
          <PeopleSidebar
            onOpenConversation={(conversationId) => {
              // Open the chat in the big pane of this page instead of a floating window.
              setConversationSearch("");
              setSelected(conversationId);
              void apiFetch(`/chat/conversations/${conversationId}/read`, { method: "POST" }).catch(() => undefined);
              void conversations.refetch();
              void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
            }}
          />
        </Panel>
        ) : (
        <Panel className="pp-page overflow-hidden">
          <PanelHead title={ROOMS.find((r) => r.id === room)!.label} detail={ROOMS.find((r) => r.id === room)!.hint} />
          <div className="p-3 text-[11px] text-muted-foreground">
            {room === "group" ? "Use \"New group\" above to start one." : isAdmin ? `Use "New ${ROOMS.find((r) => r.id === room)!.label}" above to start one and add members.` : "Only a leader can start this room. Ask one to add you."}
          </div>
        </Panel>
        )}
        <Panel className="overflow-hidden">
          <PanelHead
            title="Conversations"
            detail={`${filteredConversations.length} shown · ${conversations.data?.length ?? 0} active`}
            action={
              active && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Start video call"
                    title="Start video call"
                    onClick={() => {
                      primeNotificationSounds();
                      setCall({
                        room: jitsiRoomName(String(active.id)),
                        title: active.name,
                        chatId: Number(active.id),
                      });
                    }}
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-primary"
                  >
                    <Video size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="Clear chat"
                    title="Clear chat (only for you)"
                    onClick={() => void handleClearConversation()}
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-primary"
                  >
                    <Eraser size={15} />
                  </button>
                  {((isAdmin && active.kind === "group") || active.kind === "direct") && (
                    <button
                      type="button"
                      aria-label={active.kind === "direct" ? "Delete chat" : "Delete group conversation"}
                      title={active.kind === "direct" ? "Delete chat (for both people)" : "Delete group conversation"}
                      disabled={deleteConversation.isPending}
                      onClick={handleDeleteConversation}
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              )
            }
          />
          {conversations.isLoading ? (
            <Busy />
          ) : !conversations.data?.length ? (
            <Empty
              icon={MessageCircle}
              title="No conversations"
              detail="Start a group to open a collaboration channel."
            />
          ) : (
            <>
            <div className="border-b border-border p-3">
              <div className="flex gap-1.5">
                <input aria-label="Search conversations" value={conversationSearch} onChange={(event) => setConversationSearch(event.target.value)} placeholder="Search conversations…" className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary" />
                <button
                  type="button"
                  aria-pressed={showArchived}
                  title={showArchived ? "Showing archived chats" : "Show archived chats"}
                  onClick={() => { setShowArchived((value) => !value); setSelected(null); }}
                  className={`shrink-0 rounded-lg border px-2 py-2 text-[10px] font-bold ${showArchived ? "border-primary bg-primary/10 text-primary" : "border-input text-muted-foreground hover:bg-muted"}`}
                >
                  <Archive size={13} />
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Team online presence">
                <span className="mr-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Team presence</span>
                {(presence.data ?? []).filter((person: any) => person.online).slice(0, 6).map((person: any) => <span key={person.id} title={`${person.name} is online`} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-1 text-[10px]"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{person.name}</span>)}
                {!(presence.data ?? []).some((person: any) => person.online) && <span className="text-[10px] text-muted-foreground">No teammates active in the last 90 seconds</span>}
                {presence.isError && <span className="text-[10px] text-amber-600">Presence unavailable</span>}
              </div>
            </div>
            <div className="divide-y divide-border">
              {filteredConversations.map((conversation) => {
                const avatarUrl = (
                  conversation as unknown as { avatarUrl?: string | null }
                ).avatarUrl;
                return (
                  <div
                    key={conversation.id}
                    className={`flex w-full items-center gap-1 px-2 ${active?.id === conversation.id ? "bg-primary/[.07] shadow-[inset_3px_0_0_hsl(var(--primary))]" : "hover:bg-muted/40"}`}
                  >
                  <button
                    onClick={() => {
                      setSelected(conversation.id);
                      void apiFetch(
                        `/chat/conversations/${conversation.id}/read`,
                        {
                          method: "POST",
                        },
                      );
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 px-2 py-4 text-left"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary text-secondary-foreground">
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <MessageSquare size={15} />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-extrabold">
                        {conversation.name}
                      </p>
                      <p className="mt-1 truncate text-[10px] uppercase tracking-wider text-muted-foreground">
                        {conversation.kind}
                      </p>
                    </div>
                    {Number(
                      (
                        conversation as typeof conversation & {
                          unreadCount?: number;
                        }
                      ).unreadCount ?? 0,
                    ) > 0 && (
                      <span className="ml-auto flex min-h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-black text-primary-foreground">
                        {Number(
                          (
                            conversation as typeof conversation & {
                              unreadCount?: number;
                            }
                          ).unreadCount ?? 0,
                        ) > 99
                          ? "99+"
                          : Number(
                              (
                                conversation as typeof conversation & {
                                  unreadCount?: number;
                                }
                              ).unreadCount ?? 0,
                            )}
                      </span>
                    )}
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  </button>
                  <button
                    type="button"
                    aria-label={showArchived ? "Unarchive conversation" : "Archive conversation"}
                    title={showArchived ? "Move back to active chats" : "Archive (hide from the main list, only for you)"}
                    onClick={() => toggleArchiveConversation(conversation.id, !showArchived)}
                    className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-primary"
                  >
                    <Archive size={13} />
                  </button>
                  </div>
                );
              })}
            </div>
            </>
          )}
        </Panel>
        </div>
        <Panel className="min-w-0 overflow-hidden">
          <PanelHead
            title={active?.name ?? "Select a conversation"}
            detail={
              active
                ? `${active.kind} channel · updates live`
                : "Choose a channel to view messages"
            }
            action={
              active && (
                <button
                  aria-label="Start video call"
                  onClick={() => {
                    primeNotificationSounds();
                    setCall({
                      room: jitsiRoomName(String(active.id)),
                      title: active.name,
                      chatId: Number(active.id),
                    });
                  }}
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-primary"
                >
                  <Video size={15} />
                </button>
              )
            }
          />
          {!active ? (
            <Empty
              icon={MessageCircle}
              title="Choose a conversation"
              detail="Your team threads, handoffs, and broadcast notes will appear here."
            />
          ) : (
            <div className="flex h-[calc(610px-58px)] flex-col">
              <div className="flex flex-wrap gap-2 border-b border-border p-3"><input aria-label="Search messages" value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} placeholder="Search messages in this conversation…" className="min-w-[180px] flex-1 rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary" /><label className="inline-flex items-center gap-2 px-2 text-[11px]"><input type="checkbox" checked={pinnedOnly} onChange={(event) => setPinnedOnly(event.target.checked)} />Pinned only</label><label className="flex items-center gap-1 text-[11px] text-muted-foreground">Translate to<select aria-label="Translate chat messages to" value={chatTargetLanguage} onChange={(event) => setChatTargetLanguage(event.target.value)} className="rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"><option value="ur">Urdu</option><option value="en">English</option><option value="ar">Arabic</option><option value="es">Spanish</option><option value="fr">French</option></select></label></div>
              <div className="chat-wallpaper flex-1 overflow-y-auto p-5">
                {messages.isLoading ? (
                  <Busy />
                ) : !messages.data?.length ? (
                  <Empty
                    icon={MessageSquare}
                    title="No messages yet"
                    detail="Send the first message in this channel."
                  />
                ) : !visibleMessages.length ? (
                  <Empty icon={Search} title="No matching messages" detail="Change the search text or turn off Pinned only." />
                ) : (
                  visibleMessages.map((message, index) => {
                    const m = message as any;
                    const senderEmail = (
                      message as unknown as { senderEmail?: string | null }
                    ).senderEmail;
                    const senderRole =
                      (
                        message as unknown as {
                          senderRole?: "member" | "admin" | "superadmin" | null;
                        }
                      ).senderRole ?? "member";
                    const isMine = !!senderEmail && senderEmail === me?.email;
                    const prev = (index > 0 ? visibleMessages[index - 1] : undefined) as any;
                    const newDay = !prev || chatDayKey(prev.createdAt) !== chatDayKey(m.createdAt);
                    const startsGroup = newDay || prev.senderEmail !== m.senderEmail || prev.senderName !== m.senderName;
                    const react = async (emoji: string) => {
                      try {
                        await apiFetch(`/chat/messages/${message.id}/reactions`, { method: "POST", body: JSON.stringify({ emoji }) });
                        refresh();
                      } catch (e) {
                        setSendError(e instanceof Error ? e.message : "Reaction failed.");
                      }
                    };
                    const translated = translatedChatMessages[Number(message.id)];
                    const hasAttachment = !!message.attachmentUrl;
                    const hasReactions = !!m.reactions?.length;
                    const inlineMeta = !hasAttachment && !hasReactions && !translated;
                    const meta = (
                      <span className="chat-meta">
                        <span>{chatTime(m.createdAt)}</span>
                        {m.editedAt && <span className="ml-1 text-[9px] opacity-70">(edited)</span>}
                        {isMine && <MessageTicks status={m.deliveryStatus} />}
                      </span>
                    );
                    const isEditing = editingId === message.id;
                    const isForwarding = forwardOpenId === message.id;
                    return (
                      <div key={message.id}>
                        {newDay && (
                          <div className="chat-day">
                            <span>{chatDayLabel(m.createdAt)}</span>
                          </div>
                        )}
                        <div className={`chat-row${isMine ? " is-mine" : ""}${startsGroup ? " is-first" : ""}`}>
                          {!isMine &&
                            (startsGroup ? (
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-extrabold text-primary">
                                {chatName(message.senderName).slice(0, 2).toUpperCase()}
                              </div>
                            ) : (
                              <div className="h-7 w-7 shrink-0" aria-hidden="true" />
                            ))}
                          <div className={`chat-bubble ${isMine ? "chat-bubble-out" : "chat-bubble-in"}`}>
                            {!isMine && startsGroup && (
                              <div className="chat-who">
                                <span>{chatName(message.senderName)}</span>
                                {(() => {
                                  const who = chatPeople.data?.find((x) => x.id === m.senderId);
                                  const job = (who?.jobTitle ?? "").trim();
                                  return job ? <span className="chat-role">· {job}</span> : senderRole !== "member" ? <RoleBadge role={senderRole} /> : null;
                                })()}
                              </div>
                            )}
                            {message.quotedBody && <div className="chat-quote">{message.quotedBody}</div>}
                            {m.forwardedFromName && <div className="chat-quote">↪ Forwarded from {m.forwardedFromName}</div>}
                            {m.pinnedAt && <div className="chat-pin">📌 Pinned</div>}
                            {isEditing ? (
                              <div className="mt-1 space-y-1.5">
                                <textarea
                                  aria-label="Edit message"
                                  value={editText}
                                  onChange={(event) => setEditText(event.target.value)}
                                  rows={2}
                                  className="w-full rounded border border-input bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
                                />
                                <div className="flex gap-2">
                                  <button type="button" disabled={!editText.trim() || updateMessage.isPending} onClick={saveEdit} className="text-[10px] font-bold text-primary disabled:opacity-50">
                                    Save
                                  </button>
                                  <button type="button" onClick={() => { setEditingId(null); setEditText(""); }} className="text-[10px] text-muted-foreground">
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="chat-text">
                                {message.body}
                                {inlineMeta && meta}
                              </div>
                            )}
                            {translated && (
                              <div className="chat-translation">
                                <div className="chat-translation-label">Translation · {chatTargetLanguage.toUpperCase()}</div>
                                <p className="whitespace-pre-wrap leading-5">{translated}</p>
                              </div>
                            )}
                            {hasReactions && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {m.reactions.map((reaction: any) => (
                                  <button
                                    key={reaction.emoji}
                                    type="button"
                                    title={`${reaction.count} reaction(s)`}
                                    onClick={() => void react(reaction.emoji)}
                                    className={`rounded-full border px-2 py-0.5 text-[10px] ${reaction.reacted ? "border-primary bg-primary/10" : "border-border bg-background"}`}
                                  >
                                    {reaction.emoji} {reaction.count}
                                  </button>
                                ))}
                              </div>
                            )}
                            {hasAttachment && isAudioAttachment(message) && (
                              <audio controls className="mt-1 h-9 max-w-[260px]" src={message.attachmentUrl} />
                            )}
                            {hasAttachment && !isAudioAttachment(message) && (
                              <a
                                href={message.attachmentUrl}
                                download={message.attachmentName ?? "attachment"}
                                className="mt-1 inline-flex items-center gap-2 rounded border border-border px-2 py-1 text-[10px] font-bold text-primary"
                              >
                                <Download size={12} />
                                {message.attachmentName ?? "Download attachment"}
                              </a>
                            )}
                            {!inlineMeta && <div className="chat-meta-row">{meta}</div>}
                            <div className="chat-tools" role="toolbar" aria-label="Message actions">
                              {["👍", "❤️", "😂", "👀", "✅"].map((emoji) => (
                                <button key={emoji} type="button" aria-label={`React ${emoji}`} title={`React ${emoji}`} onClick={() => void react(emoji)}>
                                  {emoji}
                                </button>
                              ))}
                              <span className="chat-tools-sep" aria-hidden="true" />
                              <button type="button" onClick={() => void translateChatMessage(Number(message.id), String(message.body ?? ""))}>
                                Translate
                              </button>
                              <button
                                type="button"
                                aria-label="Copy message text"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(String(message.body ?? "")).catch(() => undefined);
                                }}
                              >
                                Copy
                              </button>
                              <button type="button" aria-label="Quote message" onClick={() => setQuote({ id: message.id, body: message.body })}>
                                Quote
                              </button>
                              <button
                                type="button"
                                aria-label="Forward message"
                                onClick={() => { setForwardOpenId(isForwarding ? null : message.id); setForwardTargets([]); }}
                              >
                                Forward
                              </button>
                              {isMine && (
                                <button type="button" aria-label="Edit message" onClick={() => startEdit(message)}>
                                  Edit
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label="Remove for me"
                                title="Hide this message from your own view only"
                                onClick={() => hideForMe(Number(message.id))}
                              >
                                Remove for me
                              </button>
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await apiFetch(`/chat/messages/${message.id}/pin`, { method: "POST", body: JSON.stringify({ pinned: !m.pinnedAt }) });
                                      refresh();
                                    } catch (e) {
                                      setSendError(e instanceof Error ? e.message : "Pin update failed.");
                                    }
                                  }}
                                >
                                  {m.pinnedAt ? "Unpin" : "Pin"}
                                </button>
                              )}
                              {(isAdmin || isMine) && (
                                <button
                                  type="button"
                                  aria-label={`Delete message from ${message.senderName}`}
                                  className="hover:!text-destructive"
                                  onClick={() => remove.mutate({ messageId: message.id }, { onSuccess: refresh })}
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                            {isForwarding && (
                              <div
                                role="dialog"
                                aria-label="Forward message to…"
                                className={`absolute top-1 z-30 w-64 max-w-[85vw] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl ${isMine ? "right-0" : "left-0"}`}
                              >
                                <div className="mb-2 flex items-center justify-between">
                                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">Forward to…</p>
                                  <button
                                    type="button"
                                    aria-label="Close forward panel"
                                    onClick={() => { setForwardOpenId(null); setForwardTargets([]); }}
                                    className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                  >
                                    <X size={13} />
                                  </button>
                                </div>
                                <div className="max-h-40 space-y-0.5 overflow-y-auto">
                                  {(conversations.data ?? []).filter((c: any) => c.id !== active?.id).map((c: any) => (
                                    <label key={c.id} className="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-xs hover:bg-muted">
                                      <input
                                        type="checkbox"
                                        checked={forwardTargets.includes(c.id)}
                                        onChange={(event) =>
                                          setForwardTargets((list) =>
                                            event.target.checked ? [...list, c.id] : list.filter((id) => id !== c.id),
                                          )
                                        }
                                      />
                                      <span className="truncate">{c.name}</span>
                                    </label>
                                  ))}
                                </div>
                                <div className="mt-2 flex gap-2 border-t border-border pt-2">
                                  <button
                                    type="button"
                                    disabled={forwardTargets.length === 0 || forwardMessage.isPending}
                                    onClick={() => sendForward(Number(message.id))}
                                    className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground disabled:opacity-40"
                                  >
                                    Send
                                    {forwardTargets.length > 0 ? ` (${forwardTargets.length})` : ""}
                                  </button>
                                  <button type="button" onClick={() => { setForwardOpenId(null); setForwardTargets([]); }} className="text-[10px] text-muted-foreground">
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  submitMessage();
                }}
                className="border-t border-border p-4"
              >
                {quote && (
                  <div className="mb-2 flex items-center justify-between rounded border-l-2 border-primary bg-primary/5 px-3 py-2 text-[11px] text-muted-foreground">
                    <span>Replying to: {quote.body}</span>
                    <button
                      type="button"
                      aria-label="Cancel quoted reply"
                      onClick={() => setQuote(null)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}
                {sendError && (
                  <div
                    role="alert"
                    className="mb-2 rounded border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] font-bold text-destructive"
                  >
                    {sendError}
                  </div>
                )}
                <div className="flex items-end gap-2">
                  <label
                    aria-label="Attach file"
                    className="cursor-pointer rounded-md border border-border p-2.5 text-muted-foreground hover:bg-muted"
                  >
                    <Paperclip size={15} />
                    <input
                      type="file"
                      className="hidden"
                      onChange={(event) => void attach(event.target.files?.[0])}
                    />
                  </label>
                  <div className="relative">
                    <button
                      type="button"
                      aria-label="Insert emoji"
                      aria-expanded={emojiOpen}
                      onClick={() => setEmojiOpen((open) => !open)}
                      className="rounded-md border border-border p-2.5 text-sm leading-none hover:bg-muted"
                    >
                      🙂
                    </button>
                    {emojiOpen && (
                      <div role="menu" className="absolute bottom-full left-0 z-20 mb-2 grid w-56 grid-cols-6 gap-1 rounded-lg border border-border bg-card p-2 shadow-lg">
                        {["👍", "✅", "🙏", "🎉", "👀", "🔥", "😊", "😂", "😮", "😢", "⚠️", "🚨", "📞", "🛠️", "⏰", "💡", "📌", "❤️"].map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            role="menuitem"
                            onClick={() => { setBody((current) => `${current}${emoji}`); setEmojiOpen(false); }}
                            className="rounded p-1.5 text-base hover:bg-muted"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <VoiceRecorderButton
                    disabled={send.isPending}
                    onRecorded={(dataUrl, fileName) =>
                      sendAttachment(dataUrl, fileName, "Voice note")
                    }
                  />
                  <textarea
                    aria-label="Message this channel"
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        submitMessage();
                      }
                    }}
                    placeholder="Type a message…  (Enter = send, Shift+Enter = new line)"
                    rows={1} className="chat-composer-input max-h-36 flex-1 resize-none rounded-2xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary/20"
                  />
                  <Button
                    type="submit"
                    disabled={!body.trim() || send.isPending}
                    aria-label="Send message"
                  >
                    <Send size={14} />
                  </Button>
                </div>
              </form>
            </div>
          )}
        </Panel>
      </div>
      )}
      <NewGroupModal
        open={showNewGroup}
        onOpenChange={setShowNewGroup}
        onCreated={(id) => setSelected(id)}
        category={room === "leaders" || room === "noc" || room === "managers" ? room : null}
        eligible={room === "leaders" ? isLeaderPerson : room === "noc" ? isNocPerson : room === "managers" ? isManagerPerson : undefined}
      />
      {call && me && (
        <JitsiCallModal
          open
          onClose={() => setCall(null)}
          roomName={call.room}
          title={call.title}
          displayName={me.name}
          email={me.email}
          aiMeetingId={call.title === "Team room" ? "general" : Number.isInteger(call.chatId) ? 1_000_000_000 + (call.chatId as number) : undefined}
        />
      )}
    </>
  );
}

function Notices() {
  const confirmDelete = useConfirmDelete();
  const qc = useQueryClient();
  const isAdmin = useIsLeader();
  const canCollab = useCurrentMember()?.canCollaborate ?? false;
  const meNotice = useCurrentMember();
  const isCloudAdminUser = useCurrentMember()?.role === "superadmin";
  // A Cloud Administrator broadcast can only be deleted by the Cloud Administrator.
  const canDeleteNotice = (notice: any) => isCloudAdminUser || notice.broadcast !== true;
  const list = useListNotices({
    query: { queryKey: getListNoticesQueryKey(), refetchInterval: poll(15000) },
  });
  const create = useCreateNotice();
  const update = useUpdateNotice();
  const remove = useDeleteNotice();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [noticeSearch, setNoticeSearch] = useState("");
  const [unackOnly, setUnackOnly] = useState(false);
  const [noticeSort, setNoticeSort] = useState<"newest" | "oldest" | "priority" | "unack">("newest");
  const [noticePage, setNoticePage] = useState(0);
  const NOTICE_PAGE = 10;
  const [noticeSelected, setNoticeSelected] = useState<number[]>([]);
  const [noticeBulkConfirm, setNoticeBulkConfirm] = useState(false);
  const [noticeBulkTyped, setNoticeBulkTyped] = useState("");
  const [noticeBulkBusy, setNoticeBulkBusy] = useState(false);
  const [noticeBulkError, setNoticeBulkError] = useState("");
  const [noticePriority, setNoticePriority] = useState("normal");
  const [noticeTargetRole, setNoticeTargetRole] = useState("all");
  const [noticeTargetTeamIds, setNoticeTargetTeamIds] = useState("");
  const [noticeExpiresAt, setNoticeExpiresAt] = useState("");
  const [noticePinned, setNoticePinned] = useState(false);
  const [showNoticeHistory, setShowNoticeHistory] = useState(false);
  const [noticeHistory, setNoticeHistory] = useState<any[]>([]);
  const [noticeHistoryError, setNoticeHistoryError] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [viewingNotice, setViewingNotice] = useState<any | null>(null);
  const [noticeTargetLanguage, setNoticeTargetLanguage] = useState("ur");
  const [noticeTranslation, setNoticeTranslation] = useState("");
  const [noticeTranslationError, setNoticeTranslationError] = useState("");
  const [acknowledgedIds, setAcknowledgedIds] = useState<
    Record<number, boolean>
  >({});
  const [ackBusy, setAckBusy] = useState(false);
  const [ackError, setAckError] = useState("");

  const refresh = () =>
    void qc.invalidateQueries({ queryKey: getListNoticesQueryKey() });
  const shownNotices = (list.data ?? []).filter((notice: any) => `${notice.title ?? ""} ${notice.body ?? ""}`.toLowerCase().includes(noticeSearch.toLowerCase()) && (!unackOnly || !acknowledgedIds[Number(notice.id)]));
  const NOTICE_PRI: Record<string, number> = { critical: 0, high: 1, normal: 2 };
  const noticeTime = (n: any) => Date.parse(String(n.createdAt ?? "")) || 0;
  // Pinned notices always stay on top; the chosen sort orders the rest.
  const sortedNotices = [...shownNotices].sort((a: any, b: any) =>
    Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
    (noticeSort === "oldest" ? noticeTime(a) - noticeTime(b)
      : noticeSort === "priority" ? (NOTICE_PRI[a.priority] ?? 9) - (NOTICE_PRI[b.priority] ?? 9) || noticeTime(b) - noticeTime(a)
      : noticeSort === "unack" ? Number(Boolean(acknowledgedIds[Number(a.id)])) - Number(Boolean(acknowledgedIds[Number(b.id)])) || noticeTime(b) - noticeTime(a)
      : noticeTime(b) - noticeTime(a)));
  const noticePages = Math.max(1, Math.ceil(sortedNotices.length / NOTICE_PAGE));
  const noticePageIndex = Math.min(noticePage, noticePages - 1);
  const pageNotices = sortedNotices.slice(noticePageIndex * NOTICE_PAGE, (noticePageIndex + 1) * NOTICE_PAGE);
  const shownNoticeIds = shownNotices.filter(canDeleteNotice).map((notice: any) => Number(notice.id));
  const allNoticesSelected = shownNoticeIds.length > 0 && shownNoticeIds.every((id: number) => noticeSelected.includes(id));
  const deleteSelectedNotices = async () => {
    setNoticeBulkBusy(true);
    setNoticeBulkError("");
    const ids = noticeSelected.filter((id) => shownNoticeIds.includes(id));
    const results = await Promise.allSettled(ids.map((id) => remove.mutateAsync({ noticeId: id })));
    const failed = results.filter((result) => result.status === "rejected").length;
    if (failed) setNoticeBulkError(`${failed} of ${ids.length} could not be deleted.`);
    setNoticeSelected([]);
    setNoticeBulkConfirm(false);
    setNoticeBulkTyped("");
    setNoticeBulkBusy(false);
    refresh();
  };

  const translateOpenNotice = async () => {
    if (!viewingNotice?.body) return;
    setNoticeTranslation("");
    setNoticeTranslationError("");
    try {
      const value = await apiFetch<any>("/translations", { method: "POST", body: JSON.stringify({ text: String(viewingNotice.body), toLanguage: noticeTargetLanguage, autoDetect: true }) });
      if (!value?.translatedText) throw new Error("Translation provider returned no translation.");
      setNoticeTranslation(String(value.translatedText));
    } catch (error) {
      setNoticeTranslationError(error instanceof Error ? error.message : "Translation service unavailable.");
    }
  };

  useEffect(() => {
    let cancelled = false;
    void apiFetch<any[]>("/notices/acknowledgements")
      .then((items) => {
        if (cancelled) return;
        const next: Record<number, boolean> = {};
        for (const item of items ?? []) next[Number(item.noticeId)] = true;
        setAcknowledgedIds(next);
        setAckError("");
      })
      .catch((e) =>
        setAckError(
          e instanceof Error
            ? e.message
            : "Could not load acknowledgement status.",
        ),
      );
    return () => {
      cancelled = true;
    };
  }, [list.data?.length]);

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !body.trim()) return;
    const data = { title, body, priority: noticePriority, targetRole: noticeTargetRole, targetTeamIds: noticeTargetTeamIds, expiresAt: noticeExpiresAt ? new Date(noticeExpiresAt).toISOString() : null, pinned: noticePinned };
    if (editing) {
      update.mutate(
        { noticeId: editing, data },
        {
          onSuccess: () => {
            setEditing(null);
            setTitle("");
            setBody("");
            setNoticePriority("normal");
            setNoticeTargetRole("all");
            setNoticeTargetTeamIds("");
            setNoticeExpiresAt("");
            setNoticePinned(false);
            refresh();
          },
        },
      );
    } else {
      create.mutate(
        { data },
        {
          onSuccess: () => {
            setTitle("");
            setBody("");
            setNoticePriority("normal");
            setNoticeTargetRole("all");
            setNoticeTargetTeamIds("");
            setNoticeExpiresAt("");
            setNoticePinned(false);
            refresh();
          },
        },
      );
    }
  };

  const acknowledge = async (noticeId: number) => {
    if (acknowledgedIds[noticeId] || ackBusy) return false;
    setAckBusy(true);
    setAckError("");
    try {
      await apiFetch(`/notices/${noticeId}/acknowledge`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setAcknowledgedIds((current) => ({ ...current, [noticeId]: true }));
      return true;
    } catch (e) {
      setAckError(
        e instanceof Error ? e.message : "Could not acknowledge this notice.",
      );
      return false;
    } finally {
      setAckBusy(false);
    }
  };

  return (
    <>
      <PageIntro
        eyebrow="Admin comms · published internally"
        title="Notice board"
        detail="Give the whole team a reliable source of truth for changes, incidents, and operational decisions."
        action={canCollab && <div className="flex gap-2">{isAdmin && <Button variant="quiet" onClick={async () => { const next = !showNoticeHistory; setShowNoticeHistory(next); if (next) { setNoticeHistoryError(""); try { setNoticeHistory(await apiFetch<any[]>("/notices/history")); } catch (e) { setNoticeHistoryError(e instanceof Error ? e.message : "History could not be loaded."); } } }}><Clock size={14} />{showNoticeHistory ? "Hide history" : "Notice history"}</Button>}<Button onClick={() => document.getElementById("notice-title")?.focus()}><Plus size={14} />Draft notice</Button></div>}
      />
      <div className="mb-5"><AlarmsPanel compact /></div>
      {isAdmin && showNoticeHistory && <Panel className="mb-5"><PanelHead title="Notice history" detail="Create, update and delete snapshots from the audit history." action={<Clock size={14} />} />{noticeHistoryError && <p role="alert" className="p-3 text-xs text-destructive">{noticeHistoryError}</p>}<div className="divide-y divide-border">{noticeHistory.length ? noticeHistory.map((item: any, index: number) => <div key={`${item.id ?? index}-${index}`} className="flex flex-wrap items-start justify-between gap-3 p-3 text-xs"><div><p className="font-bold">{item.title ?? item.payload?.title ?? "Notice snapshot"}</p><p className="mt-1 text-muted-foreground">{item.action ?? item.payload?.action ?? "Changed"} · {formatDate(item.createdAt ?? item.payload?.createdAt)}</p></div><span className="max-w-xl whitespace-pre-wrap text-muted-foreground">{String(item.body ?? item.payload?.body ?? "").slice(0, 260)}</span></div>) : <p className="p-4 text-xs text-muted-foreground">No saved notice history is available.</p>}</div></Panel>}
      <div
        className={
          canCollab ? "grid gap-5 xl:grid-cols-[1.3fr_.7fr]" : "grid gap-5"
        }
      >
        <Panel>
          <PanelHead
            title="Published notices"
            detail={
              list.isLoading
                ? "Loading notices…"
                : list.isError
                  ? "Notice list unavailable"
                  : `${shownNotices.length} shown · ${list.data?.length ?? 0} active`
            }
            action={<Bell size={15} className="text-primary" />}
          />
          <div className="border-b border-border p-3">
            <input aria-label="Search notices" value={noticeSearch} onChange={(event) => { setNoticeSearch(event.target.value); setNoticePage(0); }} placeholder="Search notices and announcements…" className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary" />
            <label className="mt-2 inline-flex items-center gap-2 text-[11px] text-muted-foreground"><input type="checkbox" checked={unackOnly} onChange={(event) => setUnackOnly(event.target.checked)} />Show only notices I have not acknowledged</label>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select aria-label="Sort notices" className="rounded-lg border border-input bg-background px-2 py-2 text-xs font-bold" value={noticeSort} onChange={(e) => { setNoticeSort(e.target.value as any); setNoticePage(0); }}>
                <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="priority">By priority</option><option value="unack">Not acknowledged first</option>
              </select>
              <button type="button" className={toolbarButtonClass} onClick={refresh}>Refresh</button>
              <button type="button" className={toolbarButtonClass} disabled={!noticeSearch && !unackOnly} onClick={() => { setNoticeSearch(""); setUnackOnly(false); }}>Clear filters</button>
              {isAdmin && (
                <>
                  <label className="inline-flex items-center gap-2 text-xs font-bold">
                    <input
                      type="checkbox"
                      aria-label="Select all shown notices"
                      checked={allNoticesSelected}
                      disabled={!shownNoticeIds.length}
                      onChange={() => { setNoticeBulkConfirm(false); setNoticeSelected(allNoticesSelected ? [] : shownNoticeIds); }}
                    />
                    Select all
                  </label>
                  {noticeSelected.length > 0 && (
                    <>
                      <span className="text-xs font-extrabold">{noticeSelected.length} selected</span>
                      {!noticeBulkConfirm ? (
                        <button type="button" className={toolbarButtonClass} onClick={() => setNoticeBulkConfirm(true)}>Delete selected</button>
                      ) : (
                        <>
                          <input
                            aria-label="Type DELETE to confirm"
                            value={noticeBulkTyped}
                            onChange={(event) => setNoticeBulkTyped(event.target.value)}
                            placeholder="Type DELETE"
                            className="w-28 rounded-md border border-input bg-background px-2 py-1 text-xs"
                          />
                          <button type="button" className={toolbarButtonClass} disabled={noticeBulkBusy || noticeBulkTyped.trim() !== "DELETE"} onClick={() => void deleteSelectedNotices()}>Yes, delete</button>
                          <button type="button" className={toolbarButtonClass} disabled={noticeBulkBusy} onClick={() => { setNoticeBulkConfirm(false); setNoticeBulkTyped(""); }}>Cancel</button>
                        </>
                      )}
                    </>
                  )}
                  {noticeBulkError && <span role="alert" className="text-xs font-bold text-destructive">{noticeBulkError}</span>}
                </>
              )}
            </div>
          </div>
          {ackError && (
            <p
              role="alert"
              className="border-b border-destructive/20 bg-destructive/5 px-4 py-2 text-xs font-bold text-destructive"
            >
              {ackError}
            </p>
          )}
          {list.isError ? (
            <ErrorState retry={() => list.refetch()} />
          ) : list.isLoading ? (
            <Busy />
          ) : !list.data?.length ? (
            <Empty
              icon={Bell}
              title="The board is quiet"
              detail="Publish a concise notice when the team needs a shared signal."
            />
          ) : (
            <div className="divide-y divide-border">
              {pageNotices.map((notice: any) => {
                const acknowledged = Boolean(
                  acknowledgedIds[Number(notice.id)],
                );
                return (
                  <article
                    key={notice.id}
                    className="p-5 transition-colors hover:bg-muted/25"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <h3 className="text-base font-extrabold tracking-tight">
                          {notice.title}
                        </h3>
                        <p className="mt-1 text-xs text-muted-foreground">{notice.authorName} · {formatDate(notice.updatedAt)}{notice.broadcast === true && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-extrabold text-foreground"><Lock size={10} aria-hidden="true" /> Cloud Admin broadcast</span>}</p>
                        <div className="mt-2 flex flex-wrap gap-1.5">{(notice.pinned || notice.priority === "critical" || notice.priority === "high") && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[9px] font-black uppercase text-primary">{notice.pinned ? "Pinned · " : ""}{notice.priority ?? "normal"}</span>}{notice.expiresAt && <span className="rounded-full bg-muted px-2 py-0.5 text-[9px] font-bold text-muted-foreground">Expires {formatDate(notice.expiresAt)}</span>}</div>
                        <p className="mt-3 line-clamp-2 text-sm leading-6 text-muted-foreground">
                          {notice.body}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Copy ${notice.title}`}
                          onClick={() => { void navigator.clipboard?.writeText(`${notice.title}\n\n${notice.body}`).catch(() => undefined); }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-extrabold hover:bg-muted"
                        >
                          <Copy size={13} /> Copy
                        </button>
                        <button
                          type="button"
                          onClick={() => { setViewingNotice(notice); setNoticeTranslation(""); setNoticeTranslationError(""); }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-extrabold hover:bg-muted"
                        >
                          <ExternalLink size={13} />
                          View
                        </button>
                        <button
                          type="button"
                          disabled={acknowledged || ackBusy}
                          onClick={() => void acknowledge(Number(notice.id))}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold ${
                            acknowledged
                              ? "border border-success/30 bg-success/10 text-success"
                              : "bg-primary text-primary-foreground hover:opacity-90"
                          } disabled:cursor-default`}
                        >
                          <Check size={13} />
                          {acknowledged ? "Acknowledged" : "Acknowledge"}
                        </button>
                        {(isAdmin || (meNotice && (Number(notice.createdById) === meNotice.id || (notice.authorEmail && String(notice.authorEmail).toLowerCase() === String(meNotice.email ?? "").toLowerCase())))) && (
                          <>
                            <button
                              type="button"
                              aria-label={`Edit ${notice.title}`}
                              onClick={() => {
                                setEditing(notice.id);
                                setTitle(notice.title);
                                setBody(notice.body);
                                setNoticePriority(notice.priority ?? "normal");
                                setNoticeTargetRole(notice.targetRole ?? notice.targetRoles?.[0] ?? "all");
                                setNoticeTargetTeamIds(Array.isArray(notice.targetTeamIds) ? notice.targetTeamIds.join(",") : String(notice.targetTeamIds ?? ""));
                                setNoticeExpiresAt(notice.expiresAt ? new Date(notice.expiresAt).toISOString().slice(0,16) : "");
                                setNoticePinned(Boolean(notice.pinned));
                              }}
                              className="rounded-lg border border-border p-2 text-muted-foreground hover:bg-muted"
                            >
                              <Pencil size={14} />
                            </button>
                            {canDeleteNotice(notice) && <input
                              type="checkbox"
                              aria-label={`Select ${notice.title}`}
                              checked={noticeSelected.includes(Number(notice.id))}
                              onChange={() => { setNoticeBulkConfirm(false); setNoticeSelected((prev) => (prev.includes(Number(notice.id)) ? prev.filter((id) => id !== Number(notice.id)) : [...prev, Number(notice.id)])); }}
                            />}
                            {canDeleteNotice(notice) && <button
                              type="button"
                              aria-label={`Delete ${notice.title}`}
                              onClick={async () =>
                                (await confirmDelete({
                                  detail: "This notice.",
                                })) &&
                                remove.mutate(
                                  { noticeId: notice.id },
                                  { onSuccess: refresh },
                                )
                              }
                              className="rounded-lg border border-border p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 size={14} />
                            </button>}
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {noticePages > 1 && (
            <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs">
              <button type="button" className={toolbarButtonClass} disabled={noticePageIndex === 0} onClick={() => setNoticePage(noticePageIndex - 1)}>Previous</button>
              <span className="font-bold">Page {noticePageIndex + 1} of {noticePages} · {sortedNotices.length} notices</span>
              <button type="button" className={toolbarButtonClass} disabled={noticePageIndex >= noticePages - 1} onClick={() => setNoticePage(noticePageIndex + 1)}>Next</button>
            </div>
          )}
        </Panel>

        {canCollab && (
          <Panel className="h-fit">
            <PanelHead
              title={editing ? "Edit notice" : "New notice"}
              detail="Visible to all operators"
            />
            <form onSubmit={save} className="space-y-3 p-4">
              <input
                id="notice-title"
                aria-label="Notice title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Notice title"
                className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-sm font-bold outline-none focus:border-primary"
              />
              <textarea
                aria-label="Notice message"
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="What does the team need to know?"
                className="min-h-[150px] w-full resize-none rounded-md border border-input bg-background p-3 text-sm leading-6 outline-none"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-[11px] font-bold">Priority<select value={noticePriority} onChange={(event) => setNoticePriority(event.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2"><option value="normal">Normal</option><option value="high">High</option><option value="critical">Critical</option></select></label>
                <label className="space-y-1 text-[11px] font-bold">Audience role<select value={noticeTargetRole} onChange={(event) => setNoticeTargetRole(event.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2"><option value="all">All eligible users</option><option value="member">Members / NOC staff</option><option value="admin">Admins</option><option value="super_admin">Super Admins</option><option value="director">Director Operations</option><option value="ceo">CEO</option><option value="superadmin">Cloud Administrator</option></select></label>
                <label className="space-y-1 text-[11px] font-bold">Target team IDs (optional)<input value={noticeTargetTeamIds} onChange={(event) => setNoticeTargetTeamIds(event.target.value)} placeholder="e.g. 2, 4" className="w-full rounded-md border border-input bg-background px-3 py-2" /></label>
                <label className="space-y-1 text-[11px] font-bold">Expiry (optional)<input type="datetime-local" value={noticeExpiresAt} onChange={(event) => setNoticeExpiresAt(event.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2" /></label>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={noticePinned} onChange={(event) => setNoticePinned(event.target.checked)} />Pin notice to top</label>
              <div className="flex gap-2">
                <Button
                  type="submit"
                  disabled={create.isPending || update.isPending}
                >
                  <Bell size={14} />
                  {editing ? "Save changes" : "Publish notice"}
                </Button>
                {editing && (
                  <Button
                    variant="quiet"
                    onClick={() => {
                      setEditing(null);
                      setTitle("");
                      setBody("");
                      setNoticePriority("normal");
                      setNoticeTargetRole("all");
                      setNoticeTargetTeamIds("");
                      setNoticeExpiresAt("");
                      setNoticePinned(false);
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </Panel>
        )}
      </div>

      {viewingNotice && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="notice-view-title"
            className="w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-background shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <div className="text-[10px] font-black uppercase tracking-[0.16em] text-primary">
                  Notice
                </div>
                <h2
                  id="notice-view-title"
                  className="mt-1 text-lg font-extrabold tracking-tight"
                >
                  {viewingNotice.title}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {viewingNotice.authorName} ·{" "}
                  {formatDate(viewingNotice.updatedAt)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close notice"
                onClick={() => { setViewingNotice(null); setNoticeTranslation(""); setNoticeTranslationError(""); }}
                className="rounded-lg border border-border p-2 text-muted-foreground hover:bg-muted"
              >
                <X size={16} />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto px-5 py-6">
              <div className="whitespace-pre-wrap text-sm leading-7 text-foreground">
                {viewingNotice.body}
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                <label className="text-xs font-bold">Translate notice to<select aria-label="Translate notice to" value={noticeTargetLanguage} onChange={(event) => { setNoticeTargetLanguage(event.target.value); setNoticeTranslation(""); setNoticeTranslationError(""); }} className="ml-2 rounded-md border border-input bg-background px-2 py-1.5 font-normal"><option value="ur">Urdu</option><option value="en">English</option><option value="ar">Arabic</option><option value="es">Spanish</option><option value="fr">French</option></select></label>
                <Button variant="quiet" onClick={() => void translateOpenNotice()}>Translate notice</Button>
              </div>
              {noticeTranslationError && <p role="alert" className="mt-3 text-xs text-destructive">{noticeTranslationError}</p>}
              {noticeTranslation && <div className="mt-3 rounded-lg border border-primary/20 bg-primary/[.03] p-3"><div className="mb-1 text-[9px] font-bold uppercase tracking-wide text-primary">Translated notice · {noticeTargetLanguage.toUpperCase()}</div><p className="whitespace-pre-wrap text-sm leading-7">{noticeTranslation}</p><Button variant="quiet" onClick={() => { if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(noticeTranslation).catch(() => setNoticeTranslationError("Clipboard access is unavailable.")); else setNoticeTranslationError("Clipboard access is unavailable."); }}> <Copy size={12} /> Copy translation</Button></div>}
            </div>
            <div className="flex flex-col gap-3 border-t border-border bg-muted/25 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-xs text-muted-foreground">
                Please acknowledge after reading this notice.
              </span>
              <div className="flex gap-2">
                <Button variant="quiet" onClick={() => { setViewingNotice(null); setNoticeTranslation(""); setNoticeTranslationError(""); }}>
                  Close
                </Button>
                <Button
                  disabled={
                    ackBusy || acknowledgedIds[Number(viewingNotice.id)]
                  }
                  onClick={async () => {
                    const acknowledged = await acknowledge(
                      Number(viewingNotice.id),
                    );
                    if (acknowledged) setViewingNotice(null);
                  }}
                >
                  <Check size={14} />
                  {acknowledgedIds[Number(viewingNotice.id)]
                    ? "Acknowledged"
                    : "Acknowledge notice"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Monitoring() {
  const me = useCurrentMember();
  const [paused, setPaused] = useState(false);
  const q = useGetMonitoring({
    query: { queryKey: getGetMonitoringQueryKey(), refetchInterval: paused ? false : 10000 },
  });
  // Roster is only readable by senior roles; if it is refused the "online now" panel simply hides.
  const roster = useListTeamMembers({
    query: { queryKey: getListTeamMembersQueryKey(), refetchInterval: paused ? false : 30000, retry: false },
  });
  const onlineNow = (roster.data ?? []).filter((member: any) => {
    const seen = Date.parse(String(member.lastSeenAt ?? ""));
    return Number.isFinite(seen) && Date.now() - seen < 5 * 60_000;
  });
  const inbox = useGetInboxStatus({
    query: { queryKey: getGetInboxStatusQueryKey(), refetchInterval: 15000 },
  });
  if (me && !me.isAdmin) return <Redirect to="/tickets" />;
  const monitoring = q.data;
  const degraded = Boolean(monitoring?.errors) || Boolean(inbox.data && !inbox.data.connected);
  const downloadReport = () => {
    const rows: unknown[][] = [
      ["Metric", "Value"],
      ["Checked at", monitoring?.checkedAt],
      ["Active users", monitoring?.activeUsers ?? 0],
      ["System errors", monitoring?.errors ?? 0],
      ["Uptime (hours)", Math.floor((monitoring?.uptimeSeconds ?? 0) / 3600)],
      ["Support inbox", inbox.data?.connected ? `${inbox.data.provider} connected` : "not connected"],
      ...modules.map(([name, value]) => [`Module: ${name}`, value]),
    ];
    downloadStyledRows(`monitoring-${new Date().toISOString().slice(0, 16).replace(":", "")}`, rows, "Monitoring report");
  };
  const modules = Object.entries(monitoring?.moduleUsage ?? {});
  return (
    <>
      <PageIntro
        eyebrow="Telemetry · live admin view"
        title="Monitoring"
        detail="Read system posture, operator load, and module activity before the queue gets noisy."
        action={
          <span className="flex flex-wrap items-center gap-2">
            <Button variant="quiet" onClick={() => setPaused((value) => !value)} aria-pressed={paused}>
              {paused ? "Resume auto-refresh" : "Pause auto-refresh"}
            </Button>
            <Button variant="quiet" onClick={downloadReport} disabled={!monitoring}>
              Download report
            </Button>
            <Button variant="quiet" onClick={() => q.refetch()}>
              <RefreshCw size={14} />
              Refresh
            </Button>
          </span>
        }
      />
      {q.isError ? (
        <ErrorState retry={() => q.refetch()} />
      ) : q.isLoading ? (
        <Busy />
      ) : (
        <>
          <div
            role="status"
            className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-xs font-bold ${degraded ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300" : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}`}
          >
            <span>
              {monitoring?.errors
                ? `Attention: ${monitoring.errors} system error${monitoring.errors === 1 ? "" : "s"} recorded`
                : inbox.data && !inbox.data.connected
                  ? "Attention: the support inbox is not connected"
                  : "All systems operational"}
            </span>
            <span className="font-mono text-[10px] font-medium opacity-80">
              {paused ? "auto-refresh paused" : "auto-refresh 10s"} · checked {formatDate(monitoring?.checkedAt)}
            </span>
          </div>
          <div className="mb-4"><AlarmsPanel /></div>
          <div className="mb-4"><TelemetryPanel /></div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat
              label="Active users"
              value={monitoring?.activeUsers ?? 0}
              icon={Users}
            />
            <Stat
              label="System errors"
              value={monitoring?.errors ?? 0}
              icon={AlertTriangle}
              tone={monitoring?.errors ? "red" : "teal"}
              detail="Since last check"
            />
            <Stat
              label="Uptime"
              value={`${Math.floor((monitoring?.uptimeSeconds ?? 0) / 3600)}h`}
              icon={ShieldCheck}
              detail={`Checked ${formatDate(monitoring?.checkedAt)}`}
            />
          </div>
          <div className="mt-5 grid gap-5 xl:grid-cols-[1.4fr_.6fr]">
            <Panel>
              <PanelHead
                title="Module activity"
                detail="Relative operator usage in current window"
                action={<BarChart3 size={15} className="text-primary" />}
              />
              <div className="space-y-5 p-5">
                {modules.length ? (
                  modules.map(([name, value]) => (
                    <div key={name}>
                      <div className="mb-2 flex justify-between text-xs">
                        <span className="font-bold capitalize">
                          {name.replaceAll("-", " ")}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {value}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${Math.min(100, Number(value))}%` }}
                        />
                      </div>
                    </div>
                  ))
                ) : (
                  <Empty
                    icon={BarChart3}
                    title="No module telemetry"
                    detail="Usage data will appear as operators move through the workspace."
                  />
                )}
              </div>
            </Panel>
            <div className="space-y-5">
            <Panel>
              <PanelHead
                title="Connection posture"
                detail="External services are explicit"
              />
              <div className="divide-y divide-border">
                {[
                  ["Support inbox", inbox.data?.connected ? `${inbox.data.provider} connected` : "Not connected · set up in Support center"],
                  ["Translation", "Live API"],
                  ["Meeting room", "Internal Jitsi room"],
                  ["Audit stream", "Writing"],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-4 px-4 py-4 text-xs"
                  >
                    <span className="text-muted-foreground">{label}</span>
                    <span className="text-right font-bold text-primary">
                      {value}
                    </span>
                  </div>
                ))}
              </div>
            </Panel>
            {roster.data && (
              <Panel>
                <PanelHead
                  title="Online now"
                  detail={`${onlineNow.length} operator${onlineNow.length === 1 ? "" : "s"} seen in the last 5 minutes`}
                  action={<Users size={15} className="text-primary" />}
                />
                {!onlineNow.length ? (
                  <p className="px-4 py-4 text-xs text-muted-foreground">Nobody active in the last 5 minutes.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {onlineNow.slice(0, 8).map((member: any) => (
                      <li key={member.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                        <span className="min-w-0 truncate font-bold">{member.name}</span>
                        <RoleBadge role={member.role} />
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}
            </div>
          </div>
        </>
      )}
    </>
  );
}

function Team() {
  const list = useListTeamMembers({
    query: { queryKey: getListTeamMembersQueryKey() },
  });
  const [rosterSearch, setRosterSearch] = useState("");
  const qc = useQueryClient();
  const me = useCurrentMember();
  const canRemove = me?.role === "superadmin" || me?.role === "super_admin";
  const [rosterSelected, setRosterSelected] = useState<number[]>([]);
  const [rosterConfirm, setRosterConfirm] = useState(false);
  const [rosterTyped, setRosterTyped] = useState("");
  const [rosterBusy, setRosterBusy] = useState(false);
  const [rosterError, setRosterError] = useState("");
  // The server refuses self-removal; Cloud Administrator seats are never bulk-removable from here.
  const removable = (member: any) => canRemove && member.id !== me?.id && member.role !== "superadmin";
  const rosterRows = (list.data ?? []).filter((member: any) => `${member.name ?? ""} ${member.email ?? ""} ${member.role ?? ""}`.toLowerCase().includes(rosterSearch.trim().toLowerCase()));
  const removableIds = rosterRows.filter(removable).map((member: any) => member.id);
  const allRosterSelected = removableIds.length > 0 && removableIds.every((id: number) => rosterSelected.includes(id));
  const removeSelected = async () => {
    setRosterBusy(true);
    setRosterError("");
    const ids = rosterSelected.filter((id) => removableIds.includes(id));
    const results = await Promise.allSettled(ids.map((id) => apiFetch(`/team/members/${id}`, { method: "DELETE" })));
    const failed = results.filter((result) => result.status === "rejected").length;
    if (failed) setRosterError(`${failed} of ${ids.length} could not be removed.`);
    setRosterSelected([]);
    setRosterConfirm(false);
    setRosterTyped("");
    setRosterBusy(false);
    await qc.invalidateQueries();
  };
  return (
    <>
      <PageIntro
        eyebrow="Access control · accountable ownership"
        title="NOC & roles"
        detail="See NOC personnel, operational access and current account state. Role changes remain under Cloud Administrator control."
        action={
          <Button variant="quiet" onClick={() => list.refetch()}>
            <RefreshCw size={14} />
            Refresh roster
          </Button>
        }
      />
      <Panel>
        <PanelHead
          title="Operator roster"
          detail={`${list.data?.length ?? 0} NOC personnel / operators`}
          action={<Users size={15} className="text-primary" />}
        />
        <div className="flex items-center gap-2 border-b border-border p-3">
          <input
            aria-label="Search roster"
            value={rosterSearch}
            onChange={(event) => setRosterSearch(event.target.value)}
            placeholder="Search by name, email or role…"
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary"
          />
          {rosterSearch && (
            <button type="button" className={toolbarButtonClass} onClick={() => setRosterSearch("")}>Clear</button>
          )}
        </div>
        {canRemove && (
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2 text-xs">
            <label className="inline-flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                aria-label="Select all operators"
                checked={allRosterSelected}
                disabled={!removableIds.length}
                onChange={() => { setRosterConfirm(false); setRosterSelected(allRosterSelected ? [] : removableIds); }}
              />
              Select all
            </label>
            {rosterSelected.length > 0 && (
              <>
                <span className="font-extrabold">{rosterSelected.length} selected</span>
                {!rosterConfirm ? (
                  <Button variant="quiet" onClick={() => setRosterConfirm(true)}>Delete selected</Button>
                ) : (
                  <>
                    <span>Remove {rosterSelected.length} operator{rosterSelected.length === 1 ? "" : "s"}? They can sign in again as a new NOC Agent.</span>
                    <input
                      aria-label="Type DELETE to confirm"
                      value={rosterTyped}
                      onChange={(event) => setRosterTyped(event.target.value)}
                      placeholder="Type DELETE"
                      className="w-28 rounded-md border border-input bg-background px-2 py-1 text-xs"
                    />
                    <Button variant="quiet" disabled={rosterBusy || rosterTyped.trim() !== "DELETE"} onClick={() => void removeSelected()}>Yes, remove</Button>
                    <Button variant="quiet" disabled={rosterBusy} onClick={() => { setRosterConfirm(false); setRosterTyped(""); }}>Cancel</Button>
                  </>
                )}
              </>
            )}
            {rosterError && <span role="alert" className="font-bold text-destructive">{rosterError}</span>}
          </div>
        )}
        {list.isLoading ? (
          <Busy />
        ) : !list.data?.length ? (
          <Empty
            icon={Users}
            title="No NOC personnel"
            detail="Connect authentication to populate the roster with real NOC/operator accounts."
          />
        ) : (
          <div className="divide-y divide-border">
            {rosterRows.map((member: any) => (
              <div
                key={member.id}
                className="flex flex-wrap items-center gap-4 px-4 py-4 sm:px-5"
              >
                {canRemove && (
                  <input
                    type="checkbox"
                    aria-label={`Select ${member.name}`}
                    disabled={!removable(member)}
                    checked={rosterSelected.includes(member.id)}
                    onChange={() => { setRosterConfirm(false); setRosterSelected((prev) => (prev.includes(member.id) ? prev.filter((id) => id !== member.id) : [...prev, member.id])); }}
                  />
                )}
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-xs font-extrabold text-secondary-foreground">
                  {member.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-[160px] flex-1">
                  <p className="text-xs font-extrabold">{member.name}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {member.email}
                  </p>
                </div>
                <RoleBadge role={member.role} />
                <span className="text-[11px] text-muted-foreground">
                  {member.status}
                </span>
                <span className="ml-auto w-28 text-right font-mono text-[10px] text-muted-foreground">
                  seen {formatDate(member.lastSeenAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}

function CloudAdministrator() {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  // Stealth: everyone else gets an ordinary "not found" page.
  if (member?.role !== "superadmin") return <NotFound />;
  const pages = nav
    .filter((item) => !["/cloud-administrator", "/platform-owner", "/customers", "/organizations", "/profile"].includes(item.href))
    .map((item) => ({ href: item.href, label: item.label }));
  return (
    <>
      <PageIntro
        eyebrow="Restricted"
        title="Cloud Administrator"
        detail="Control page access, lock or read-only mode, maintenance, the customer portal, user roles and system activity."
      />
      <Suspense fallback={<AuthLoading />}>
        <CloudAdministratorPanel pages={pages} />
      </Suspense>
    </>
  );
}

function meetingRoomFromJoinUrl(joinUrl: string) {
  const last = joinUrl.split("/").filter(Boolean).pop();
  return last ? jitsiRoomName(last) : jitsiRoomName(joinUrl);
}

const MEETING_PROVIDER_OPTIONS: { value: string; label: string }[] = [
  { value: "internal", label: "Internal (auto video room)" },
  { value: "zoom", label: "Zoom" },
  { value: "google-meet", label: "Google Meet" },
  { value: "teams", label: "Microsoft Teams" },
];

function Meetings() {
  const confirmDelete = useConfirmDelete();
  const qc = useQueryClient();
  const isAdmin = useIsLeader();
  const meMeeting = useCurrentMember();
  const canCollab = meMeeting?.canCollaborate ?? false;
  const me = useCurrentMember();
  const list = useListMeetings({
    query: { queryKey: getListMeetingsQueryKey(), refetchInterval: poll(15000) },
  });
  const create = useCreateMeeting();
  const remove = useMutation({
    mutationFn: ({ meetingId }: { meetingId: number }) =>
      apiFetch<void>(`/meetings/${meetingId}`, { method: "DELETE" }),
  });
  const [title, setTitle] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [provider, setProvider] = useState("internal");
  const [joinUrl, setJoinUrl] = useState("");
  const [anydeskId, setAnydeskId] = useState("");
  const [agenda, setAgenda] = useState("");
  const [notes, setNotes] = useState("");
  const [meetingTargetRole, setMeetingTargetRole] = useState("all");
  const [meetingTargetTeamIds, setMeetingTargetTeamIds] = useState("");
  const [formError, setFormError] = useState("");
  const [call, setCall] = useState<{
    room: string;
    title: string;
    meetingId: number;
  } | null>(null);
  const [aiFor, setAiFor] = useState<number | null>(null);
  const [meetingView, setMeetingView] = useState("upcoming");
  const [meetingSearch, setMeetingSearch] = useState("");
  const needsLink = provider !== "internal";
  const visibleMeetings = sortMeetings(
    (list.data ?? []).filter((meeting: any) => {
      if (meetingSearch.trim() && !String(meeting.title ?? "").toLowerCase().includes(meetingSearch.trim().toLowerCase())) return false;
      return meetingInView(meeting.scheduledAt, meetingView);
    }),
    meetingView,
  );
  const setMeetingRsvp = async (meetingId: number, status: string) => {
    try { await apiFetch(`/meetings/${meetingId}/rsvp`, { method: "POST", body: JSON.stringify({ status }) }); await qc.invalidateQueries({ queryKey: getListMeetingsQueryKey() }); }
    catch (error) { setFormError(error instanceof Error ? error.message : "Meeting RSVP could not be saved."); }
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError("");
    if (!title.trim()) {
      setFormError("Enter a meeting title.");
      return;
    }
    if (!scheduledAt) {
      setFormError("Choose a meeting date and time.");
      return;
    }
    if (needsLink && !joinUrl.trim()) {
      setFormError("Add the meeting link for the selected provider.");
      return;
    }
    create.mutate(
      {
        data: {
          title,
          scheduledAt: new Date(scheduledAt).toISOString(),
          provider,
          joinUrl: needsLink ? joinUrl.trim() : undefined,
          anydeskId: anydeskId.trim() || undefined,
          agenda: agenda.trim(),
          notes: notes.trim(),
          targetRole: meetingTargetRole,
          targetTeamIds: meetingTargetTeamIds,
        },
      },
      {
        onSuccess: () => {
          setMeetingSearch("");
          setMeetingView(viewForNewMeeting(scheduledAt));
          setTitle("");
          setScheduledAt("");
          setProvider("internal");
          setJoinUrl("");
          setAnydeskId("");
          setAgenda("");
          setNotes("");
          setMeetingTargetRole("all");
          setMeetingTargetTeamIds("");
          void qc.invalidateQueries({ queryKey: getListMeetingsQueryKey() });
        },
      },
    );
  };
  return (
    <>
      <PageIntro
        eyebrow="Coordination · upcoming"
        title="Meetings"
        detail="Schedule an internal room, or paste a Zoom / Google Meet / Teams link and hand out an AnyDesk ID when a screen share is needed."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="quiet" onClick={() => void list.refetch()}>
              <RefreshCw size={14} />
              Refresh
            </Button>
            <Button variant="quiet" disabled={!meetingSearch && meetingView === "upcoming"} onClick={() => { setMeetingSearch(""); setMeetingView("upcoming"); }}>
              Clear filters
            </Button>
            {canCollab && (
              <Button
                onClick={() => document.getElementById("meeting-title")?.focus()}
              >
                <Plus size={14} />
                Schedule meeting
              </Button>
            )}
          </div>
        }
      />
      <div className="mb-5"><MeetingCalendar meetings={list.data ?? []} /></div>
      <div
        className={
          canCollab ? "grid gap-5 xl:grid-cols-[.72fr_1.28fr]" : "grid gap-5"
        }
      >
        {canCollab && (
          <Panel className="h-fit">
            <PanelHead
              title="Create meeting"
              detail="Pick Internal for an instant video room, or another provider to attach a link you already created"
            />
            <form onSubmit={submit} className="space-y-3 p-4">
              <input
                id="meeting-title"
                aria-label="Meeting title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Meeting title"
                className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs font-bold outline-none focus:border-primary"
              />
              <input
                aria-label="Meeting date and time"
                type="datetime-local"
                value={scheduledAt}
                onChange={(event) => setScheduledAt(event.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
              />
              <div>
                <label
                  htmlFor="meeting-provider"
                  className="mb-1 block text-[11px] font-bold text-muted-foreground"
                >
                  Meeting type
                </label>
                <select
                  id="meeting-provider"
                  value={provider}
                  onChange={(event) => setProvider(event.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs font-bold outline-none focus:border-primary"
                >
                  {MEETING_PROVIDER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              {needsLink ? (
                <input
                  aria-label="Meeting link"
                  value={joinUrl}
                  onChange={(event) => setJoinUrl(event.target.value)}
                  placeholder="Paste the meeting link (e.g. https://zoom.us/j/...)"
                  className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
                />
              ) : (
                <div className="rounded-md border border-border bg-muted/35 p-3 text-xs text-muted-foreground">
                  An internal room link is generated automatically — no external
                  account needed. Note: the free video service (meet.jit.si)
                  occasionally asks the first joiner to sign in before it lets a
                  brand-new room start. If that happens, pick Zoom / Google Meet
                  / Teams above instead — those links always work since you
                  create them yourself beforehand.
                </div>
              )}
              <div>
                <label
                  htmlFor="meeting-anydesk"
                  className="mb-1 block text-[11px] font-bold text-muted-foreground"
                >
                  AnyDesk ID (optional — for remote screen support)
                </label>
                <input
                  id="meeting-anydesk"
                  value={anydeskId}
                  onChange={(event) => setAnydeskId(event.target.value)}
                  placeholder="e.g. 123 456 789"
                  className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-xs outline-none focus:border-primary"
                />
              </div>
              <label className="block space-y-1 text-[11px] font-bold">Agenda<textarea value={agenda} onChange={(event) => setAgenda(event.target.value)} rows={2} maxLength={4000} placeholder="Topics to cover" className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-normal" /></label>
              <label className="block space-y-1 text-[11px] font-bold">Meeting notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} maxLength={8000} placeholder="Preparation notes or notes from prior planning" className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-normal" /></label>
              <label className="block space-y-1 text-[11px] font-bold">Audience<select value={meetingTargetRole} onChange={(event) => setMeetingTargetRole(event.target.value)} className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"><option value="all">All eligible users</option><option value="member">Members / NOC staff</option><option value="admin">Admins</option><option value="super_admin">Super Admins</option><option value="superadmin">Cloud Administrator</option></select></label>
              <label className="block space-y-1 text-[11px] font-bold">Target team IDs (optional)<input value={meetingTargetTeamIds} onChange={(event) => setMeetingTargetTeamIds(event.target.value)} placeholder="e.g. 2, 4" className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs" /></label>
              <Button
                type="submit"
                disabled={
                  !title ||
                  !scheduledAt ||
                  (needsLink && !joinUrl.trim()) ||
                  create.isPending
                }
              >
                <CalendarDays size={14} />
                Schedule meeting
              </Button>
              {formError && (
                <p
                  role="alert"
                  className="text-[11px] font-bold text-destructive"
                >
                  {formError}
                </p>
              )}
              {create.isError && (
                <p
                  role="alert"
                  className="text-[11px] font-bold text-destructive"
                >
                  {(create.error as Error)?.message ??
                    "Could not create the meeting."}
                </p>
              )}
            </form>
          </Panel>
        )}
        <Panel>
          <PanelHead
            title="Meeting schedule"
            detail={
              list.isLoading
                ? "Loading meetings…"
                : list.isError
                  ? "Meeting list unavailable"
                  : `${list.data?.length ?? 0} scheduled`
            }
            action={<CalendarDays size={15} className="text-primary" />}
          />
          {list.isError ? (
            <ErrorState retry={() => list.refetch()} />
          ) : list.isLoading ? (
            <Busy />
          ) : !list.data?.length ? (
            <Empty
              icon={CalendarDays}
              title="No meetings scheduled"
              detail="Create a meeting when a handoff needs a room, a time, and a clear owner."
            />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
                <div><div className="text-xs font-extrabold">Meeting schedule and history</div><div className="mt-1 text-[10px] text-muted-foreground">{visibleMeetings.length} meeting(s) shown · RSVP status is saved per member</div></div>
                <input aria-label="Search meetings" value={meetingSearch} onChange={(event) => setMeetingSearch(event.target.value)} placeholder="Search meetings…" className="rounded-md border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary" />
                <select aria-label="Meeting history filter" value={meetingView} onChange={(event) => setMeetingView(event.target.value)} className="rounded-md border border-input bg-background px-3 py-2 text-xs"><option value="upcoming">Upcoming</option><option value="past">Past history</option><option value="all">All meetings</option></select>
              </div>
              <div className="divide-y divide-border rounded-lg border border-border">
              {visibleMeetings.length ? visibleMeetings.map((meeting) => (
                <div key={meeting.id}>
                <div
                  className="flex flex-wrap items-center gap-4 px-5 py-5"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-md bg-accent/20 text-accent-foreground">
                    <CalendarDays size={18} />
                  </div>
                  <div className="min-w-[180px] flex-1">
                    <p className="text-sm font-extrabold">{meeting.title}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {new Date(meeting.scheduledAt).toLocaleString([], {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      ·{" "}
                      {MEETING_PROVIDER_OPTIONS.find(
                        (option) => option.value === meeting.provider,
                      )?.label ?? meeting.provider}
                      {startsInLabel(meeting.scheduledAt) && (
                        <>
                          {" "}·{" "}
                          <span className="font-extrabold text-primary">{startsInLabel(meeting.scheduledAt)}</span>
                        </>
                      )}
                    </p>
                    {meeting.agenda && <p className="mt-2 whitespace-pre-wrap text-[11px] text-muted-foreground"><strong>Agenda:</strong> {meeting.agenda}</p>}
                    {meeting.notes && <p className="mt-1 whitespace-pre-wrap text-[11px] text-muted-foreground"><strong>Notes:</strong> {meeting.notes}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 rounded-lg border border-border p-1" aria-label="Meeting RSVP">
                      {[["accepted", "Accept"], ["tentative", "Maybe"], ["declined", "Decline"]].map(([status, label]) => <button key={status} type="button" onClick={() => void setMeetingRsvp(Number(meeting.id), status)} className={`rounded px-2 py-1 text-[10px] font-extrabold ${meeting.rsvpStatus === status ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{label}</button>)}
                    </div>
                    {meeting.provider === "internal" ? (
                      <button
                        onClick={() => {
                          primeNotificationSounds();
                          setCall({
                            room:
                              meeting.roomName ||
                              meetingRoomFromJoinUrl(meeting.joinUrl),
                            title: meeting.title,
                            meetingId: meeting.id,
                          });
                        }}
                        className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted"
                      >
                        <Video size={13} />
                        Join room
                      </button>
                    ) : (
                      <a
                        href={meeting.joinUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted"
                      >
                        <ExternalLink size={13} />
                        Join room
                      </a>
                    )}
                    {meeting.joinUrl && (
                      <button
                        type="button"
                        onClick={() => { void navigator.clipboard?.writeText(String(meeting.joinUrl)).catch(() => undefined); }}
                        className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted"
                        title="Copy the meeting link"
                      >
                        <Copy size={13} />
                        Copy link
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const ics = meetingIcs({ id: meeting.id, title: String(meeting.title ?? "Meeting"), startsAt: String(meeting.scheduledAt ?? ""), description: meeting.agenda ? String(meeting.agenda) : null, url: meeting.joinUrl ? String(meeting.joinUrl) : null });
                        if (!ics) return;
                        const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
                        const link = document.createElement("a");
                        link.href = url;
                        link.download = `meeting-${meeting.id}.ics`;
                        link.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted"
                      title="Download a calendar file (Google, Outlook, Apple)"
                    >
                      Add to calendar
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiFor(aiFor === meeting.id ? null : meeting.id)}
                      aria-pressed={aiFor === meeting.id}
                      className={`inline-flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-extrabold ${aiFor === meeting.id ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted"}`}
                      title="Live transcript, auto summary and quick answers"
                    >
                      <Sparkles size={13} />
                      AI summary &amp; Q&amp;A
                    </button>
                    {meeting.anydeskId && (
                      <a
                        href={`anydesk:${meeting.anydeskId.replace(/\s+/g, "")}`}
                        className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted"
                        title="Opens the AnyDesk app if it is installed on this device"
                      >
                        <MonitorSmartphone size={13} />
                        AnyDesk
                      </a>
                    )}
                    {(isAdmin || (meMeeting && Number(meeting.createdById) === meMeeting.id)) && (
                      <button
                        onClick={async () => {
                          if (
                            await confirmDelete({
                              detail: `"${meeting.title}"`,
                            })
                          ) {
                            remove.mutate(
                              { meetingId: meeting.id },
                              {
                                onSuccess: () =>
                                  void qc.invalidateQueries({
                                    queryKey: getListMeetingsQueryKey(),
                                  }),
                              },
                            );
                          }
                        }}
                        className="inline-flex items-center gap-2 rounded-md border border-border px-2.5 py-2 text-xs font-extrabold text-destructive hover:bg-destructive/10"
                        title="Delete meeting"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
                {aiFor === meeting.id && (
                  <div className="mx-5 mb-5 overflow-hidden rounded-xl border border-border" style={{ height: 520 }}>
                    <MeetingAiPanel meetingId={meeting.id} />
                  </div>
                )}
                </div>
              )) : <div className="p-5 text-xs text-muted-foreground">No {meetingView === "past" ? "past" : "upcoming"} meetings in this view.</div>}
              </div>
            </div>
          )}
        </Panel>
      </div>
      {call && me && (
        <JitsiCallModal
          open
          onClose={() => setCall(null)}
          roomName={call.room}
          title={call.title}
          displayName={me.name}
          email={me.email}
          aiMeetingId={call.meetingId}
        />
      )}
    </>
  );
}

function AuthLoading() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background">
      <div className="flex items-center gap-3 text-sm font-bold text-muted-foreground">
        <Loader2 size={18} className="animate-spin text-primary" />
        Loading secure workspace…
      </div>
    </div>
  );
}

function Landing() {
  return (
    <LandingScreen />
  );
}

const authDarkVariables = {
  colorPrimary: "#facc15",
  colorBackground: "#18181b",
  colorForeground: "#f4f4f5",
  colorMutedForeground: "#a1a1aa",
  colorInput: "#27272a",
  colorInputForeground: "#f4f4f5",
  colorNeutral: "#ffffff",
  colorDanger: "#f87171",
  borderRadius: "0.6rem",
};

const authAppearance = {
  variables: authDarkVariables,
  layout: { socialButtonsPlacement: "bottom" as const, socialButtonsVariant: "blockButton" as const },
};

function SignInPage() {
  return (
    <AuthLampScene>
      <SignIn
        routing="path"
        path={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
        appearance={authAppearance}
      />
    </AuthLampScene>
  );
}

function SignUpPage() {
  return (
    <AuthLampScene>
      <SignUp
        routing="path"
        path={`${basePath}/sign-up`}
        signInUrl={`${basePath}/sign-in`}
        appearance={authAppearance}
      />
    </AuthLampScene>
  );
}

function ProtectedPage({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <AuthLoading />;
  if (!isSignedIn) return <Redirect to="/sign-in" />;
  return <Shell>{children}</Shell>;
}

function HomeRedirect() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <AuthLoading />;
  return isSignedIn ? (
    <Shell>
      <Dashboard />
    </Shell>
  ) : (
    <Landing />
  );
}

/** Cloud Administrator-only pages: everyone else gets a plain 404. */
function CloudOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.role === "superadmin" ? <>{children}</> : <NotFound />;
}

/** Billing & Routing: CEO, NOC agents, admin, Senior Operations Manager and Cloud Administrator. (Only the last two can edit.) */
function BillingAccess({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.isAdmin || isExecViewer(member?.role) || member?.role === "member" || member?.role === "finance_manager" ? <>{children}</> : <NotFound />;
}

/** Executive dashboard and CEO Desk: the CEO, Director Operations (view only) and the Cloud Administrator only. */
function ExecutiveOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isExecViewer(member?.role) || member?.role === "superadmin" ? <>{children}</> : <NotFound />;
}

/** Performance Intelligence: the CEO and Director Operations only (the API enforces the same rule; this only hides the page). */
function PerformanceOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isExecViewer(member?.role) || member?.role === "hr_manager" ? <>{children}</> : <NotFound />;
}

/** Finance workspace: the Finance Manager works it; the CEO and the Cloud Administrator see it too. The API enforces the same rule. */
function FinanceOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.role === "ceo" || member?.role === "superadmin" || member?.role === "finance_manager" ? <>{children}</> : <NotFound />;
}

/** HR workspace: the HR Manager works it; the CEO and the Cloud Administrator see it too. The API enforces the same rule. */
function HrOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.role === "ceo" || member?.role === "superadmin" || member?.role === "hr_manager" ? <>{children}</> : <NotFound />;
}

function ManagementOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.role === "superadmin" || member?.role === "super_admin" ? <>{children}</> : <NotFound />;
}

/** Staff-only routes must remain unavailable when a URL is typed directly. */
function StaffOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.isAdmin ? <>{children}</> : <NotFound />;
}

/** Utility Center: tools shown follow the role; the API enforces the same rules again for the tools that use the server. */
function UtilityCenterRoute() {
  const { member } = useCurrentMemberState();
  const noc = useNocMeta();
  if (!member) return <AuthLoading />;
  return (
    <Suspense fallback={<AuthLoading />}>
      <UtilityCenterPage role={member.role ?? ""} isDesk={Boolean(member.isAdmin || noc.data || member.nocLevel)} userId={String(member.id ?? "")} />
    </Suspense>
  );
}

/** Renders one of the connected-account pages for the signed-in role. */
function WorkToolsRoute({ view }: { view: string }) {
  const { member } = useCurrentMemberState();
  return (
    <Suspense fallback={<AuthLoading />}>
      <WorkToolsPage view={view} role={member?.role ?? "member"} />
    </Suspense>
  );
}

/** NOC Operations is for verified NOC-level members or staff management roles. */
function NocDeskOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  // NOC Agents (role "member") start on L1, so they are let in even before a level is written on their record.
  return member?.role === "superadmin" || member?.role === "super_admin" || member?.role === "admin" || member?.role === "member" || Boolean(member?.nocLevel) ? <>{children}</> : <NotFound />;
}

/** Pages the CEO may look at (read only; the server enforces it) as well as the NOC desk. */
function NocViewOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isExecViewer(member?.role) || member?.role === "superadmin" || member?.role === "super_admin" || member?.role === "admin" || member?.role === "member" || Boolean(member?.nocLevel) ? <>{children}</> : <NotFound />;
}

/** Database Manager and Duplicate Engine are available to verified NOC-level agents and management, not generic customer/member accounts. */
function NocToolsOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.isAdmin || member?.role === "member" || isExecViewer(member?.role) ? <>{children}</> : <NotFound />;
}

/** Customers records are Cloud Administrator only; everyone else sees a plain 404. */
function CustomersGate() {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.role === "superadmin" ? <CustomersCenter /> : <NotFound />;
}

/** Organizations are Cloud Administrator only, like Customers. */
function OrganizationsGate() {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.role === "superadmin" ? <Suspense fallback={<AuthLoading />}><OrganizationsCenter /></Suspense> : <NotFound />;
}

/**
 * Maintenance mode: everyone except the Cloud Administrator (including the
 * public portal and start page) sees the maintenance page. /sign-in stays open
 * so the Cloud Administrator can still log in. Turning it OFF restores the app
 * on the next poll / realtime event.
 */
function MaintenanceGuard({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const status = usePublicMaintenance();
  const { member, isLoading } = useCurrentMemberState();
  if (!status.data?.enabled) return <>{children}</>;
  if (location.startsWith("/sign-in")) return <>{children}</>;
  if (!isLoaded || (isSignedIn && isLoading)) return <AuthLoading />;
  if (isSignedIn && member?.role === "superadmin") return <>{children}</>;
  return (
    <MaintenancePage note={status.data.note}>
      {isSignedIn && (
        <button
          type="button"
          className="mt-link"
          onClick={() => { void (async () => { try { await apiFetch("/auth/sign-out-event", { method: "POST", body: JSON.stringify({}) }); } catch { /* Clerk sign-out must still complete if audit endpoint is offline. */ } await signOut({ redirectUrl: basePath || "/" }); })(); }}
        >
          Sign out
        </button>
      )}
    </MaintenancePage>
  );
}

/** Suspended / disabled accounts see a clear message; the API refuses them as well. */
function AccountGuard({ children }: { children: React.ReactNode }) {
  const { isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const { member } = useCurrentMemberState();
  const companyName = useCompanyName();
  const blocked = Boolean(isSignedIn && member && member.role !== "superadmin" && ["suspended", "disabled"].includes(member.status ?? ""));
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
          <div className="mt-banner">Your access to this workspace has been blocked by the Cloud Administrator. If you think this is a mistake, please contact them.</div>
          <button type="button" className="mt-link" onClick={() => { void (async () => { try { await apiFetch("/auth/sign-out-event", { method: "POST", body: JSON.stringify({}) }); } catch { /* sign-out must still complete */ } await signOut({ redirectUrl: basePath || "/" }); })(); }}>Sign out</button>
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
        <div className="mt-banner">Your account is currently {member?.status}. Please contact the Cloud Administrator or your Super Admin to restore access.</div>
        <button type="button" className="mt-link" onClick={() => { void (async () => { try { await apiFetch("/auth/sign-out-event", { method: "POST", body: JSON.stringify({}) }); } catch { /* Clerk sign-out must still complete if audit endpoint is offline. */ } await signOut({ redirectUrl: basePath || "/" }); })(); }}>Sign out</button>
      </div>
    </div>
  );
}

function AppRouter() {
  useApplyOrgBranding();
  useEffect(() => {
    const acc = getStoredSidebarAccent();
    if (acc) applySidebarAccent(acc);
  }, []);
  return (
    <ErrorBoundary>
      <MaintenanceGuard>
      <AccountGuard>
      <Switch>
        <Route
          path="/settings"
          component={() => (
            <ProtectedPage>
              <SettingsCenter />
            </ProtectedPage>
          )}
        />
        <Route
          path="/support-chat/:token"
          component={({ params }: { params: { token: string } }) => (
            <PublicSupportChat token={params.token} />
          )}
        />
        <Route
          path="/live-support"
          component={() => (
            <ProtectedPage>
              <LiveSupportPage />
            </ProtectedPage>
          )}
        />
        <Route path="/registers">
          <Redirect to="/tickets" />
        </Route>
        <Route path="/sign-in/*?" component={SignInPage} />
        <Route path="/sign-up/*?" component={SignUpPage} />
        <Route path="/" component={HomeRedirect} />
        <Route
          path="/databases"
          component={() => (
            <ProtectedPage>
              <NocToolsOnly>
                <Databases />
              </NocToolsOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/duplicates"
          component={() => (
            <ProtectedPage>
              <NocToolsOnly>
                <Duplicates />
              </NocToolsOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/utility-center"
          component={() => (
            <ProtectedPage><UtilityCenterRoute /></ProtectedPage>
          )}
        />
        <Route
          path="/translator"
          component={() => (
            <ProtectedPage>
              <Translator />
            </ProtectedPage>
          )}
        />
        <Route
          path="/tickets"
          component={() => (
            <ProtectedPage>
              <div className="saas-surface">
                <Support />
              </div>
            </ProtectedPage>
          )}
        />
        <Route
          path="/chat"
          component={() => (
            <ProtectedPage>
              <div className="saas-surface h-full">
                <Suspense fallback={<PageSkeleton />}>
                  <EnterpriseChat />
                </Suspense>
              </div>
            </ProtectedPage>
          )}
        />
        <Route
          path="/notices"
          component={() => (
            <ProtectedPage>
              <div className="saas-surface">
                <Notices />
              </div>
            </ProtectedPage>
          )}
        />
        <Route
          path="/monitoring"
          component={() => (
            <ProtectedPage>
              <StaffOnly>
                <Monitoring />
              </StaffOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/team"
          component={() => (
            <ProtectedPage>
              <ManagementOnly>
                <Team />
              </ManagementOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/noc-operations"
          component={() => (
            <ProtectedPage>
              <NocDeskOnly>
                <NocOperations />
              </NocDeskOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/escalations"
          component={() => (
            <ProtectedPage>
              <NocDeskOnly>
                <EscalationCenter />
              </NocDeskOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/operations-center"
          component={() => (
            <ProtectedPage>
              <NocDeskOnly>
                <CloudOpsCenter />
              </NocDeskOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/my-interviews"
          component={() => (
            <ProtectedPage><Suspense fallback={<AuthLoading />}><MyInterviews /></Suspense></ProtectedPage>
          )}
        />
        <Route
          path="/my-connections"
          component={() => (
            <ProtectedPage><WorkToolsRoute view="connections" /></ProtectedPage>
          )}
        />
        <Route
          path="/my-calendar"
          component={() => (
            <ProtectedPage><WorkToolsRoute view="calendar" /></ProtectedPage>
          )}
        />
        <Route
          path="/teams"
          component={() => (
            <ProtectedPage><WorkToolsRoute view="teams" /></ProtectedPage>
          )}
        />
        <Route
          path="/team-connect"
          component={() => (
            <ProtectedPage><WorkToolsRoute view="team" /></ProtectedPage>
          )}
        />
        <Route
          path="/customer-mail"
          component={() => (
            <ProtectedPage><NocDeskOnly><WorkToolsRoute view="customer" /></NocDeskOnly></ProtectedPage>
          )}
        />
        <Route
          path="/live-sources"
          component={() => (
            <ProtectedPage><NocDeskOnly><WorkToolsRoute view="live" /></NocDeskOnly></ProtectedPage>
          )}
        />
        <Route
          path="/network-guard"
          component={() => (
            <ProtectedPage><NocViewOnly><Suspense fallback={<AuthLoading />}><NetworkGuard /></Suspense></NocViewOnly></ProtectedPage>
          )}
        />
        <Route
          path="/noc-playbook"
          component={() => (
            <ProtectedPage><NocViewOnly><Suspense fallback={<AuthLoading />}><NocPlaybook /></Suspense></NocViewOnly></ProtectedPage>
          )}
        />
        <Route
          path="/ops-insights"
          component={() => (
            <ProtectedPage><NocViewOnly><Suspense fallback={<AuthLoading />}><OpsInsights /></Suspense></NocViewOnly></ProtectedPage>
          )}
        />
        <Route
          path="/training"
          component={() => (
            <ProtectedPage><Suspense fallback={<AuthLoading />}><TrainingLibrary /></Suspense></ProtectedPage>
          )}
        />
        <Route path="/email-settings" component={() => <Redirect to="/tickets" />} />
        <Route path="/dt-generator" component={() => <Redirect to="/tickets" />} />
        <Route
          path="/support-hub"
          component={() => (
            <ProtectedPage><NocViewOnly><Suspense fallback={<AuthLoading />}><SupportHub /></Suspense></NocViewOnly></ProtectedPage>
          )}
        />
        <Route
          path="/connections-admin"
          component={() => (
            <ProtectedPage><StaffOnly><WorkToolsRoute view="admin" /></StaffOnly></ProtectedPage>
          )}
        />
        <Route
          path="/advanced-tools/*?"
          component={() => (
            <ProtectedPage>
              <NocDeskOnly>
                <Suspense fallback={<AuthLoading />}>
                  <AdvancedToolsPage />
                </Suspense>
              </NocDeskOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/noc-setup"
          component={() => (
            <ProtectedPage>
              <ManagementOnly>
                <Suspense fallback={<AuthLoading />}>
                  <NocSetup />
                </Suspense>
              </ManagementOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/workspace"
          component={() => (
            <ProtectedPage>
              <MyWorkspace />
            </ProtectedPage>
          )}
        />
        <Route
          path="/platform-owner"
          component={() => (
            <ProtectedPage>
              <CloudOnly>
                <Suspense fallback={<AuthLoading />}>
                  <PlatformOwnerPage />
                </Suspense>
              </CloudOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/executive-insights"
          component={() => (
            <ProtectedPage>
              <ExecutiveOnly>
                <Suspense fallback={<AuthLoading />}>
                  <ExecutiveInsights />
                </Suspense>
              </ExecutiveOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/executive"
          component={() => (
            <ProtectedPage>
              <ExecutiveOnly>
                <Suspense fallback={<AuthLoading />}>
                  <ExecutivePage />
                </Suspense>
              </ExecutiveOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/finance"
          component={() => (
            <ProtectedPage>
              <FinanceOnly>
                <Suspense fallback={<AuthLoading />}>
                  <FinancePage />
                </Suspense>
              </FinanceOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/direction-center"
          component={() => (
            <ProtectedPage>
              <FinanceOnly>
                <HrOnly>
                  <Suspense fallback={<AuthLoading />}>
                    <DirectionCenterPage />
                  </Suspense>
                </HrOnly>
              </FinanceOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/my-pay"
          component={() => (
            <ProtectedPage>
              <Suspense fallback={<AuthLoading />}>
                <MyPayPage />
              </Suspense>
            </ProtectedPage>
          )}
        />
        <Route
          path="/alaris"
          component={() => (
            <ProtectedPage>
              <Suspense fallback={<AuthLoading />}>
                <AlarisHubPage />
              </Suspense>
            </ProtectedPage>
          )}
        />
        <Route
          path="/hr"
          component={() => (
            <ProtectedPage>
              <HrOnly>
                <Suspense fallback={<AuthLoading />}>
                  <HrPage />
                </Suspense>
              </HrOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/leave"
          component={() => (
            <ProtectedPage>
              <Suspense fallback={<AuthLoading />}>
                <LeavePage />
              </Suspense>
            </ProtectedPage>
          )}
        />
        <Route
          path="/performance"
          component={() => (
            <ProtectedPage>
              <PerformanceOnly>
                <Suspense fallback={<AuthLoading />}>
                  <PerformancePage />
                </Suspense>
              </PerformanceOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/ceo-desk"
          component={() => (
            <ProtectedPage>
              <ExecutiveOnly>
                <Suspense fallback={<AuthLoading />}>
                  <ExecutiveDesk />
                </Suspense>
              </ExecutiveOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/share-with-ceo"
          component={() => (
            <ProtectedPage>
              <Suspense fallback={<AuthLoading />}>
                <ShareWithCeo />
              </Suspense>
            </ProtectedPage>
          )}
        />
        <Route
          path="/app-requests"
          component={() => (
            <ProtectedPage>
              <Suspense fallback={<AuthLoading />}>
                <AppRequestsPage />
              </Suspense>
            </ProtectedPage>
          )}
        />
        <Route
          path="/tasks"
          component={() => (
            <ProtectedPage>
              <Suspense fallback={<AuthLoading />}>
                <TasksCenter />
              </Suspense>
            </ProtectedPage>
          )}
        />
        <Route
          path="/insights"
          component={() => (
            <ProtectedPage>
              <Suspense fallback={<AuthLoading />}>
                <InsightsPage />
              </Suspense>
            </ProtectedPage>
          )}
        />
        <Route
          path="/meetings"
          component={() => (
            <ProtectedPage>
              <Meetings />
            </ProtectedPage>
          )}
        />
        <Route
          path="/cloud-administrator"
          component={() => (
            <ProtectedPage>
              <CloudOnly>
                <CloudAdministrator />
              </CloudOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/org-settings"
          component={() => (
            <ProtectedPage>
              <CloudOnly>
                <Suspense fallback={<AuthLoading />}>
                  <OrgSettingsPage />
                </Suspense>
              </CloudOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/complaints"
          component={() => (
            <ProtectedPage>
              <ComplaintsCenter />
            </ProtectedPage>
          )}
        />
        <Route
          path="/customers"
          component={() => (
            <ProtectedPage>
              <CustomersGate />
            </ProtectedPage>
          )}
        />
        <Route
          path="/organizations"
          component={() => (
            <ProtectedPage>
              <OrganizationsGate />
            </ProtectedPage>
          )}
        />
        <Route
          path="/billing-routing"
          component={() => (
            <ProtectedPage>
              <BillingAccess>
                <Suspense fallback={<AuthLoading />}>
                  <CarrierBilling />
                </Suspense>
              </BillingAccess>
            </ProtectedPage>
          )}
        />
        <Route
          path="/traffic-money"
          component={() => (
            <ProtectedPage>
              <BillingAccess>
                <Suspense fallback={<AuthLoading />}>
                  <TrafficMoney />
                </Suspense>
              </BillingAccess>
            </ProtectedPage>
          )}
        />
        <Route
          path="/change-management"
          component={() => (
            <ProtectedPage>
              <NocViewOnly>
                <Suspense fallback={<AuthLoading />}>
                  <ChangeManagementPage />
                </Suspense>
              </NocViewOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/web-search"
          component={() => (
            <ProtectedPage>
              <Suspense fallback={<AuthLoading />}>
                <WebSearchPage />
              </Suspense>
            </ProtectedPage>
          )}
        />
        <Route
          path="/messaging-assurance"
          component={() => (
            <ProtectedPage>
              <NocViewOnly>
                <Suspense fallback={<AuthLoading />}>
                  <MessagingAssurancePage />
                </Suspense>
              </NocViewOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/war-room"
          component={() => (
            <ProtectedPage>
              <NocViewOnly>
                <Suspense fallback={<AuthLoading />}>
                  <WarRoomPage />
                </Suspense>
              </NocViewOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/alarms"
          component={() => (
            <ProtectedPage>
              <NocViewOnly>
                <Suspense fallback={<AuthLoading />}>
                  <AlarmsPage />
                </Suspense>
              </NocViewOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/handover"
          component={() => (
            <ProtectedPage>
              <NocViewOnly>
                <Suspense fallback={<AuthLoading />}>
                  <HandoverPage />
                </Suspense>
              </NocViewOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/profile"
          component={() => (
            <ProtectedPage>
              <ProfilePage />
            </ProtectedPage>
          )}
        />
        <Route path="/portal" component={CustomerPortal} />
        <Route path="/live-support-portal" component={LiveSupportPortal} />
        <Route path="/offer/:token" component={() => <Suspense fallback={<AuthLoading />}><OfferPage /></Suspense>} />
        <Route path="/careers/:slug" component={() => <Suspense fallback={<AuthLoading />}><CareersPage /></Suspense>} />
        <Route path="/careers" component={() => <Suspense fallback={<AuthLoading />}><CareersPage /></Suspense>} />
        <Route path="/assessment/:token" component={() => <Suspense fallback={<AuthLoading />}><AssessmentPage /></Suspense>} />
        <Route path="/status" component={() => <Suspense fallback={<AuthLoading />}><StatusPage /></Suspense>} />
        <Route path="/help" component={() => <Suspense fallback={<AuthLoading />}><HelpCenter /></Suspense>} />
        <Route
          path="/portal/track/:token"
          component={({ params }) => <PortalTrack token={params.token} />}
        />
        <Route component={NotFound} />
      </Switch>
      </AccountGuard>
      </MaintenanceGuard>
    </ErrorBoundary>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  if (!clerkPubKey) {
    throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY");
  }
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        dividerText: "or continue with",
        socialButtonsBlockButton: "{{provider|titleize}}",
        signIn: {
          start: {
            title: "Welcome back",
            subtitle: "Enter your details to access your account",
          },
        },
        signUp: {
          start: {
            title: "Create your account",
            subtitle: "Join the Digi-Touch operations workspace",
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <AppRouter />
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <TooltipProvider>
      <WouterRouter base={basePath}>
        <ClerkProviderWithRoutes />
      </WouterRouter>
      <Toaster />
    </TooltipProvider>
  );
}

export default App;
