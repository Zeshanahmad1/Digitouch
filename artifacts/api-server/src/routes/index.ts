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

const router: IRouter = Router();

router.use(healthRouter);
// Token-authenticated guest chat: must be mounted before the authenticated routers.
router.use(publicSupportChatRouter);
router.use(operationRouter);
router.use(ticketAutomationRouter);
router.use(managementRouter);
router.use(followUpsRouter);
router.use(dtRegisterRouter);
router.use(agentSupportChatRouter);
router.use(inlineEditRouter);
router.use(meetingAiRouter);
router.use(realtimeRouter);

export default router;
