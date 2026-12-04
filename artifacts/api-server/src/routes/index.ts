import { Router, type IRouter } from "express";
import healthRouter from "./health";
import operationRouter from "./operation";
import ticketAutomationRouter from "./ticket-automation";
import managementRouter from "./management";
import followUpsRouter from "./followups";
import dtRegisterRouter from "./dt-register";
import inlineEditRouter from "./inline-edit";
import meetingAiRouter from "./meeting-ai";
import realtimeRouter, { publicRealtimeRouter } from "./realtime";
import { publicSupportChatRouter, agentSupportChatRouter } from "./support-chat";
import { publicLiveSupportRouter } from "./live-support-portal";
import { publicTicketCsatRouter, ticketWorkspaceRouter } from "./ticket-workspace";
import cloudRouter, { publicAccessRouter } from "./cloud";
import complaintsRouter, { publicPortalRouter } from "./complaints";
import nocRouter from "./noc";
import appRequestsRouter from "./app-requests";
import billingRouter from "./billing";
import executiveRouter from "./executive";
import orgRouter from "./org";
import shiftsRouter from "./shifts";
import nmsRouter, { publicNmsRouter } from "./nms";
import searchRouter from "./search";
import telemetryRouter, { telemetryMiddleware } from "./telemetry";
import layerRouter from "./layer";
import tasksRouter from "./tasks";
import assistantRouter from "./assistant";
import webSearchRouter from "./web-search";
import opsCenterRouter from "./ops-center";
import connectorsRouter from "./connectors";
import webhookSetupRouter from "./webhook-setup";
import assuranceRouter from "./assurance";
import assuranceCampaignsRouter from "./assurance-campaigns";
import assuranceNodesRouter from "./assurance-nodes";
import assuranceConnectionsRouter from "./assurance-connections";
import { publicAssuranceConnRouter } from "./assurance-conn-hooks";
import { publicAssuranceNodeRouter } from "./assurance-node-agent";
import { publicAssuranceRouter } from "./assurance-hooks";
import connectionsRouter from "./connections";
import myLinksRouter from "./my-links";
import recruitmentRouter from "./recruitment";
import interviewsRouter from "./interviews";
import offersRouter, { publicOfferRouter } from "./offers";
import { publicCareersRouter } from "./public-careers";
import assessmentsRouter, { publicAssessmentRouter } from "./assessments";
import lifecycleRouter from "./lifecycle";
import myToolsRouter from "./my-tools";
import liveSourcesRouter from "./live-sources";
import peopleRouter from "./people";
import organizationsRouter from "./organizations";
import networkGuardRouter, { publicNetworkRouter } from "./network-guard";
import trafficRouter, { publicTrafficRouter } from "./traffic";
import handoverRouter from "./handover";
import playbookRouter from "./playbook";
import supportHubRouter, { publicSupportHubRouter } from "./support-hub";
import kbStarterRouter from "./kb-starter";
import opsInsightsRouter from "./ops-insights";
import devicesRouter from "./devices";
import trainingRouter from "./training";
import financeRouter from "./finance";
import hrRouter from "./hr";
import orgSettingsRouter from "./org-settings";
import complianceRouter from "./compliance";
import bonusRouter from "./bonus";
import performanceRouter from "./performance";
import alarisRouter from "./alaris";
import warRoomRouter from "./war-room";
import runbookSuggestRouter from "./runbook-suggest";
import changeMgmtRouter from "./change-mgmt";
import financePlusRouter from "./finance-plus";
import hrPlusRouter from "./hr-plus";
import directionRouter from "./direction";
import utilityRouter from "./utility";
import aiRouter from "./ai";
import infraRouter, { publicInfraRouter } from "./infra";

const router: IRouter = Router();

// Measures every API request for the live Monitoring screen (count, 5xx errors, latency).
router.use(telemetryMiddleware);
router.use(healthRouter);
// Token-authenticated guest chat: must be mounted before the authenticated routers.
router.use(publicAccessRouter);
router.use(publicPortalRouter);
router.use(publicSupportChatRouter);
router.use(publicLiveSupportRouter);
router.use(publicTicketCsatRouter);
router.use(publicRealtimeRouter);
// Public careers page: open vacancies and online applications (no sign-in).
router.use(publicCareersRouter);
router.use(publicAssessmentRouter);
// Secure offer / agreement link for candidates (no sign-in; random personal token, rate limited).
router.use(publicOfferRouter);
// Token-protected NMS webhook: mounted before the authenticated routers (it has no sign-in).
router.use(publicNmsRouter);
// Delivery-receipt webhooks for Messaging Assurance (provider signature or shared secret; no sign-in).
router.use(publicAssuranceRouter);
// Delivery receipts for a person's own saved provider (own address + own secret; no sign-in).
router.use(publicAssuranceConnRouter);
// Android SIM test nodes talk here with signed requests (no sign-in).
router.use(publicAssuranceNodeRouter);
// Token-protected network ingest (route samples, syslog, node heartbeats): also before sign-in.
router.use(publicNetworkRouter);
// Token-protected gateway feed (CDR/DLR batches, heartbeats, block list): also before sign-in.
router.use(publicTrafficRouter);
// Public status page and knowledge base (read only, rate-limited).
router.use(publicSupportHubRouter);
// Wake-on-first-request edge hook for sleeping tenants (rate-limited public).
router.use(publicInfraRouter);
// Organization identity (company name, logo, brand color, ticket prefix): GET is public
// (no sign-in) so the sign-in/sign-up screen and other public pages can read it; PUT is
// still Cloud-Administrator-only (checked inside the router itself).
router.use(orgSettingsRouter);
router.use(operationRouter);
router.use(devicesRouter);
router.use(ticketAutomationRouter);
router.use(managementRouter);
router.use(followUpsRouter);
router.use(dtRegisterRouter);
router.use(agentSupportChatRouter);
router.use(ticketWorkspaceRouter);
router.use(inlineEditRouter);
router.use(meetingAiRouter);
router.use(realtimeRouter);
router.use(cloudRouter);
router.use(complaintsRouter);
router.use(nocRouter);
router.use(appRequestsRouter);
router.use(billingRouter);
router.use(executiveRouter);
router.use(orgRouter);
router.use(shiftsRouter);
router.use(nmsRouter);
router.use(searchRouter);
router.use(telemetryRouter);
router.use(layerRouter);
router.use(tasksRouter);
router.use(assistantRouter);
router.use(aiRouter);
router.use(webSearchRouter);
router.use(opsCenterRouter);
router.use(connectorsRouter);
router.use(webhookSetupRouter);
router.use(assuranceRouter);
router.use(assuranceCampaignsRouter);
router.use(assuranceNodesRouter);
router.use(assuranceConnectionsRouter);
router.use(connectionsRouter);
router.use(myLinksRouter);
router.use(recruitmentRouter);
router.use(assessmentsRouter);
router.use(lifecycleRouter);
router.use(interviewsRouter);
router.use(offersRouter);
router.use(myToolsRouter);
// Utility Center: network checks, exchange rates, status, QR labels, spreadsheet preview (all under /my/utility, sign-in required).
router.use(utilityRouter);
router.use(liveSourcesRouter);
// People, private chat, channels, calls, mobile verification: after the operation router, so sign-in is required.
router.use(peopleRouter);
router.use(organizationsRouter);
router.use(networkGuardRouter);
router.use(playbookRouter);
router.use(supportHubRouter);
router.use(kbStarterRouter);
router.use(opsInsightsRouter);
router.use(trainingRouter);
router.use(financeRouter);
router.use(hrRouter);
router.use(complianceRouter);
router.use(bonusRouter);
router.use(performanceRouter);
// Phase 9: Alaris Labs hub (role-aware tabs; each route checks its own tab).
router.use(alarisRouter);
// Phase 12: Incident War Room (NOC desk and managers; the CEO reads only).
router.use(warRoomRouter);
router.use(runbookSuggestRouter);
// Phase 13: Change Management (NOC desk and managers; the CEO reads only).
router.use(changeMgmtRouter);
// Phase 8: vendor bills, payroll, payslips, P&L / HR appraisals and roster / Direction Center. Each guards its own routes.
router.use(financePlusRouter);
router.use(hrPlusRouter);
router.use(directionRouter);
router.use(trafficRouter);
router.use(handoverRouter);
router.use(infraRouter);

export default router;
