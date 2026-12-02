/**
 * Local stand-in for the "@workspace/api-client-react" package.
 *
 * That package is normally auto-generated (in the Replit multi-artifact
 * workspace) from the api-server's routes and is NOT part of this export —
 * only the `operation-database-system` (frontend) and `api-server`
 * (backend) artifacts were exported, not the shared `lib/api-client-react`
 * package the frontend's tsconfig.json references.
 *
 * This file re-implements the same hook names / query-key names that
 * src/App.tsx, src/hooks/use-current-member.ts,
 * src/components/new-group-modal.tsx and
 * src/components/cloud-administrator-panel.tsx import, wired directly to the real
 * REST endpoints in api-server/src/routes/operation.ts via the existing
 * apiFetch() helper + @tanstack/react-query. No other file needs to
 * change — vite.config.ts and tsconfig.json alias
 * "@workspace/api-client-react" to this file.
 */
import {
  useMutation,
  useQuery,
  type UseMutationOptions,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { apiFetch } from "./api-fetch";

type QueryExtra<T> = { query?: Partial<UseQueryOptions<T>> };
type MutationExtra<TResp, TVars> = UseMutationOptions<TResp, Error, TVars>;

function buildPath(template: string, vars: Record<string, unknown> = {}) {
  return template.replace(/:([a-zA-Z]+)/g, (_match, key: string) => {
    const value = vars[key];
    if (value === undefined) {
      throw new Error(`Missing path parameter "${key}" for ${template}`);
    }
    return String(value);
  });
}

/** GET hook with no path params, e.g. useListDatabases(), useGetActivity() */
function createNoParamQuery<T>(key: string, path: string) {
  const getQueryKey = () => [key] as const;
  function useHook(options?: QueryExtra<T>) {
    return useQuery<T>({
      queryKey: getQueryKey(),
      queryFn: () => apiFetch<T>(path),
      ...(options?.query ?? {}),
    });
  }
  return { useHook, getQueryKey };
}

/** GET hook with a single numeric path param, e.g. useGetDatabase(id) */
function createOneParamQuery<T>(key: string, template: string) {
  const getQueryKey = (id: number) => [key, id] as const;
  function useHook(id: number, options?: QueryExtra<T>) {
    return useQuery<T>({
      queryKey: getQueryKey(id),
      queryFn: () => apiFetch<T>(buildPath(template, { id })),
      ...(options?.query ?? {}),
    });
  }
  return { useHook, getQueryKey };
}

/**
 * Mutation hook whose `mutate`/`mutateAsync` variables object supplies any
 * path params (by name) plus an optional `data` payload for the body.
 * Covers create (`{ data }`), update (`{ xId, data }`) and delete
 * (`{ xId }`) shapes used throughout the app.
 */
function createMutation<TResp = any, TVars extends Record<string, any> = any>(
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  template: string,
) {
  return function useHook(options?: MutationExtra<TResp, TVars>) {
    return useMutation<TResp, Error, TVars>({
      mutationFn: (vars: TVars) => {
        const path = buildPath(template, vars ?? {});
        const hasBody = vars && "data" in vars && vars.data !== undefined;
        return apiFetch<TResp>(path, {
          method,
          body: hasBody ? JSON.stringify((vars as any).data) : undefined,
        });
      },
      ...options,
    });
  };
}

// ---------------------------------------------------------------------
// Dashboard / activity / health / monitoring
// ---------------------------------------------------------------------
const dashboardSummary = createNoParamQuery<any>(
  "dashboard-summary",
  "/dashboard/summary",
);
export const useGetDashboardSummary = dashboardSummary.useHook;
export const getGetDashboardSummaryQueryKey = dashboardSummary.getQueryKey;

const activity = createNoParamQuery<any[]>("activity", "/activity");
export const useGetActivity = activity.useHook;
export const getGetActivityQueryKey = activity.getQueryKey;

const monitoring = createNoParamQuery<any>("monitoring", "/monitoring");
export const useGetMonitoring = monitoring.useHook;
export const getGetMonitoringQueryKey = monitoring.getQueryKey;

const health = createNoParamQuery<any>("healthz", "/healthz");
export const useHealthCheck = health.useHook;
export const getHealthCheckQueryKey = health.getQueryKey;

// ---------------------------------------------------------------------
// Databases + rows
// ---------------------------------------------------------------------
const listDatabases = createNoParamQuery<any[]>("databases", "/databases");
export const useListDatabases = listDatabases.useHook;
export const getListDatabasesQueryKey = listDatabases.getQueryKey;

const getDatabase = createOneParamQuery<any>("database", "/databases/:id");
export const useGetDatabase = getDatabase.useHook;
export const getGetDatabaseQueryKey = getDatabase.getQueryKey;

const listDatabaseRows = createOneParamQuery<any[]>(
  "database-rows",
  "/databases/:id/rows",
);
export const useListDatabaseRows = listDatabaseRows.useHook;
export const getListDatabaseRowsQueryKey = listDatabaseRows.getQueryKey;

export const useCreateDatabase = createMutation("POST", "/databases");
export const useUpdateDatabase = createMutation(
  "PATCH",
  "/databases/:databaseId",
);
export const useDeleteDatabase = createMutation(
  "DELETE",
  "/databases/:databaseId",
);
export const useCreateDatabaseRow = createMutation(
  "POST",
  "/databases/:databaseId/rows",
);
export const useUpdateDatabaseRow = createMutation(
  "PATCH",
  "/databases/:databaseId/rows/:rowId",
);
export const useDeleteDatabaseRow = createMutation(
  "DELETE",
  "/databases/:databaseId/rows/:rowId",
);

// ---------------------------------------------------------------------
// Duplicate engine
// ---------------------------------------------------------------------
const listDuplicateAnalyses = createNoParamQuery<any[]>(
  "duplicate-analyses",
  "/duplicate-analyses",
);
export const useListDuplicateAnalyses = listDuplicateAnalyses.useHook;
export const getListDuplicateAnalysesQueryKey =
  listDuplicateAnalyses.getQueryKey;

const getDuplicateAnalysis = createOneParamQuery<any>(
  "duplicate-analysis",
  "/duplicate-analyses/:id",
);
export const useGetDuplicateAnalysis = getDuplicateAnalysis.useHook;
export const getGetDuplicateAnalysisQueryKey = getDuplicateAnalysis.getQueryKey;

export const useCreateDuplicateAnalysis = createMutation(
  "POST",
  "/duplicate-analyses",
);

// ---------------------------------------------------------------------
// Translator
// ---------------------------------------------------------------------
export const useTranslateText = createMutation("POST", "/translations");

// ---------------------------------------------------------------------
// Support inbox / tickets / templates
// ---------------------------------------------------------------------
const listTickets = createNoParamQuery<any[]>("tickets", "/support/tickets");
export const useListTickets = listTickets.useHook;
export const getListTicketsQueryKey = listTickets.getQueryKey;

const listTicketReplies = createOneParamQuery<any[]>(
  "ticket-replies",
  "/support/tickets/:id/replies",
);
export const useListTicketReplies = listTicketReplies.useHook;
export const getListTicketRepliesQueryKey = listTicketReplies.getQueryKey;

const listReplyTemplates = createNoParamQuery<any[]>(
  "reply-templates",
  "/support/templates",
);
export const useListReplyTemplates = listReplyTemplates.useHook;
export const getListReplyTemplatesQueryKey = listReplyTemplates.getQueryKey;

const inboxStatus = createNoParamQuery<any>(
  "inbox-status",
  "/support/inbox/status",
);
export const useGetInboxStatus = inboxStatus.useHook;
export const getGetInboxStatusQueryKey = inboxStatus.getQueryKey;

export const useCreateTicket = createMutation("POST", "/support/tickets");
export const useUpdateTicket = createMutation(
  "PATCH",
  "/support/tickets/:ticketId",
);
export const useSendTicketReply = createMutation(
  "POST",
  "/support/tickets/:ticketId/replies",
);
export const useCreateReplyTemplate = createMutation(
  "POST",
  "/support/templates",
);

// ---------------------------------------------------------------------
// Team chat
// ---------------------------------------------------------------------
const listConversations = createNoParamQuery<any[]>(
  "conversations",
  "/chat/conversations",
);
export const useListConversations = listConversations.useHook;
export const getListConversationsQueryKey = listConversations.getQueryKey;

const listMessages = createOneParamQuery<any[]>(
  "messages",
  "/chat/conversations/:id/messages",
);
export const useListMessages = listMessages.useHook;
export const getListMessagesQueryKey = listMessages.getQueryKey;

export const useCreateConversation = createMutation(
  "POST",
  "/chat/conversations",
);
export const useDeleteConversation = createMutation(
  "DELETE",
  "/chat/conversations/:conversationId",
);
export const useCreateMessage = createMutation(
  "POST",
  "/chat/conversations/:conversationId/messages",
);
export const useDeleteMessage = createMutation(
  "DELETE",
  "/chat/messages/:messageId",
);
export const useUpdateMessage = createMutation(
  "PATCH",
  "/chat/messages/:messageId",
);
export const useHideMessage = createMutation(
  "POST",
  "/chat/messages/:messageId/hide-for-me",
);
export const useForwardMessage = createMutation(
  "POST",
  "/chat/messages/:messageId/forward",
);
export const useArchiveConversation = createMutation(
  "POST",
  "/chat/conversations/:conversationId/archive",
);

// ---------------------------------------------------------------------
// Notice board
// ---------------------------------------------------------------------
const listNotices = createNoParamQuery<any[]>("notices", "/notices");
export const useListNotices = listNotices.useHook;
export const getListNoticesQueryKey = listNotices.getQueryKey;

export const useCreateNotice = createMutation("POST", "/notices");
export const useUpdateNotice = createMutation("PATCH", "/notices/:noticeId");
export const useDeleteNotice = createMutation("DELETE", "/notices/:noticeId");

// ---------------------------------------------------------------------
// Team & roles
// ---------------------------------------------------------------------
const currentMember = createNoParamQuery<any>("team-me", "/team/me");
export const useGetCurrentMember = currentMember.useHook;
export const getGetCurrentMemberQueryKey = currentMember.getQueryKey;

const listTeamMembers = createNoParamQuery<any[]>(
  "team-members",
  "/team/members",
);
export const useListTeamMembers = listTeamMembers.useHook;
export const getListTeamMembersQueryKey = listTeamMembers.getQueryKey;

export const useUpdateMemberRole = createMutation(
  "PATCH",
  "/team/members/:memberId/role",
);

// ---------------------------------------------------------------------
// Meetings
// ---------------------------------------------------------------------
const listMeetings = createNoParamQuery<any[]>("meetings", "/meetings");
export const useListMeetings = listMeetings.useHook;
export const getListMeetingsQueryKey = listMeetings.getQueryKey;

export const useCreateMeeting = createMutation("POST", "/meetings");
export const useDeleteMeeting = createMutation(
  "DELETE",
  "/meetings/:meetingId",
);

// ---------------------------------------------------------------------
// Organization identity (Phase 1/2 of white-label support): company name,
// support e-mail, ticket prefix, e-mail signature, brand color, logo.
// Anyone signed in may read it; only the Cloud Administrator may change it
// (see org-settings-page.tsx for the editor, routes/org-settings.ts for the API).
// ---------------------------------------------------------------------
export type OrgSettings = {
  companyName: string;
  supportEmail: string;
  ticketPrefix: string;
  emailSignature: string;
  primaryColor: string;
  logoUrl: string;
  faviconUrl?: string;
  loginBackdrop?: string;
  themePreset?: "system" | "light" | "dark";
  legalName?: string;
  registrationNumber?: string;
  taxId?: string;
  contactPhone?: string;
  address?: string;
  websiteUrl?: string;
  senderName?: string;
  senderEmail?: string;
  notificationTemplates?: string;
  defaultSlaHours?: number;
  criticalSlaHours?: number;
  ticketCategories?: string;
  dtiPrefix?: string;
  dtoPrefix?: string;
  dttPrefix?: string;
  generatorPadding?: number;
  defaultRole?: string;
  require2fa?: boolean;
  allowedDomains?: string;
  activeConnectors?: string[];
  webhookUrl?: string;
  tenantIsolation?: boolean;
  sessionTimeoutMinutes?: number;
  ipGuardActive?: boolean;
  timezone?: string;
  currency?: string;
  language?: string;
  dateFormat?: string;
  reportLetterhead?: string;
  reportFooter?: string;
  exportWatermark?: string;
};
const orgSettings = createNoParamQuery<OrgSettings>(
  "org-settings",
  "/org-settings",
);
export const useGetOrgSettings = orgSettings.useHook;
export const getGetOrgSettingsQueryKey = orgSettings.getQueryKey;
export const useUpdateOrgSettings = createMutation("PUT", "/org-settings");

/** This deployment's company name, falling back to "Digi-Touch" while it loads or if it was never set. Use anywhere a page shows the company name in UI text. */
export function useCompanyName(): string {
  const { data } = useGetOrgSettings();
  return data?.companyName || "Digi-Touch";
}
