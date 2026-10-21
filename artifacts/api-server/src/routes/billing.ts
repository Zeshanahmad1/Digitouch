/**
 * Billing & Routing (route /billing/*): persistence, Excel upload parsing and styled Excel download.
 * The logic lives in ../lib/billing-router.ts; this file only connects it to the generic records store.
 */
import { createBillingRouter } from "../lib/billing-router";
import { create, one, records, remove, update } from "./operation";
import { logger } from "../lib/logger";

export default createBillingRouter({ records, one, create, update, remove }, (message, err) => logger.error({ err }, message));
