import { Router, type IRouter } from "express";
import healthRouter from "./health";
import operationRouter from "./operation";
import ticketAutomationRouter from "./ticket-automation";
import managementRouter from "./management";
import followUpsRouter from "./followups";
import dtRegisterRouter from "./dt-register";
import inlineEditRouter from "./inline-edit";
import meetingAiRouter from "./meeting-ai";
import realtimeRouter from "./realtime";
import { publicSupportChatRouter, agentSupportChatRouter } from "./support-chat";
import cloudRouter, { publicAccessRouter } from "./cloud";
import complaintsRouter, { publicPortalRouter } from "./complaints";
import nocRouter from "./noc";
import orgRouter from "./org";
import shiftsRouter from "./shifts";
import nmsRouter, { publicNmsRouter } from "./nms";
import searchRouter from "./search";
import telemetryRouter, { telemetryMiddleware } from "./telemetry";
import layerRouter from "./layer";
import opsCenterRouter from "./ops-center";

const router: IRouter = Router();

// Measures every API request for the live Monitoring screen (count, 5xx errors, latency).
router.use(telemetryMiddleware);
router.use(healthRouter);
// Token-authenticated guest chat: must be mounted before the authenticated routers.
router.use(publicAccessRouter);
router.use(publicPortalRouter);
router.use(publicSupportChatRouter);
// Token-protected NMS webhook: mounted before the authenticated routers (it has no sign-in).
router.use(publicNmsRouter);
router.use(operationRouter);
router.use(ticketAutomationRouter);
router.use(managementRouter);
router.use(followUpsRouter);
router.use(dtRegisterRouter);
router.use(agentSupportChatRouter);
router.use(inlineEditRouter);
router.use(meetingAiRouter);
router.use(realtimeRouter);
router.use(cloudRouter);
router.use(complaintsRouter);
router.use(nocRouter);
router.use(orgRouter);
router.use(shiftsRouter);
router.use(nmsRouter);
router.use(searchRouter);
router.use(telemetryRouter);
router.use(layerRouter);
router.use(opsCenterRouter);

export default router;
