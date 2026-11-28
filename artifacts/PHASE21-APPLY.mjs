#!/usr/bin/env node
/** Phase 21: Escalations no longer hang for a manager without a NOC profile. Idempotent; all-or-nothing. Run: node artifacts/PHASE21-APPLY.mjs */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const file = join(process.cwd(), "artifacts/api-server/src/routes/noc.ts");
const find = "  if (isMgmt(req)) return { agent: await myAgent(req), mgmt: true };\n";
const put = "  if (isMgmt(req)) {\n    const agent = await myAgent(req);\n    if (!agent) { res.status(403).json({ error: \"Your account has no NOC profile yet. Ask an administrator to add you to the team.\" }); return null; }\n    return { agent, mgmt: true };\n  }\n";
const src = readFileSync(file, "utf8");
if (src.includes("has no NOC profile yet")) { console.log("Phase 21: already applied."); process.exit(0); }
if (src.split(find).length !== 2) { console.error("Anchor not found exactly once; nothing written."); process.exit(1); }
writeFileSync(file, src.replace(find, put));
console.log("Phase 21: applied.");
