#!/usr/bin/env node
/** Phase 22: automatic webhook secret + setup panel. Idempotent; all-or-nothing. Run: node artifacts/PHASE22-APPLY.mjs */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.cwd();
const A = "artifacts/api-server/src/", F = "artifacts/operation-database-system/src/components/";
const edits = [
  { file: A + "index.ts", done: "ensureWebhookSecret",
    find: "import { configWarnings } from \"./lib/startup-checks\";\n",
    put: "import { configWarnings } from \"./lib/startup-checks\";\nimport { ensureWebhookSecret } from \"./lib/webhook-secret\";\nimport { insertRow, rows as dbRows } from \"./lib/noc-engine\";\n" },
  { file: A + "index.ts", done: "ensureWebhookSecret({",
    find: "  void initIpGuard();\n",
    put: "  void initIpGuard();\n  // Alarm webhook secret: uses NMS_WEBHOOK_SECRET if set, otherwise creates one automatically.\n  void ensureWebhookSecret({ env: process.env, load: () => dbRows(\"system-secret\") as never, save: (p) => insertRow(\"system-secret\", p as never) }).catch((err) => logger.error({ err }, \"Could not set up the webhook secret\"));\n" },
  { file: A + "routes/index.ts", done: "from \"./webhook-setup\"",
    find: "import connectorsRouter from \"./connectors\";\n",
    put: "import connectorsRouter from \"./connectors\";\nimport webhookSetupRouter from \"./webhook-setup\";\n" },
  { file: A + "routes/index.ts", done: "router.use(webhookSetupRouter);",
    find: "router.use(connectorsRouter);\n",
    put: "router.use(connectorsRouter);\nrouter.use(webhookSetupRouter);\n" },
  { file: F + "cloud-admin-extras.tsx", done: "function WebhookToken(",
    find: "/** Which integrations and secrets are configured (never their values), plus ready-to-copy webhook URLs. */\n",
    put: "/** The automatically created webhook token (Cloud Administrator only). */\nfunction WebhookToken() {\n  const qc = useQueryClient();\n  const [show, setShow] = useState(false);\n  const q = useQuery({ queryKey: [\"webhook-setup\"], queryFn: () => apiFetch<any>(\"/integrations/webhook-setup\") });\n  const rotate = useMutation({ mutationFn: () => apiFetch<any>(\"/integrations/webhook-setup/rotate\", { method: \"POST\" }), onSuccess: (d) => qc.setQueryData([\"webhook-setup\"], d) });\n  if (!q.data) return null;\n  return (\n    <div className=\"space-y-2 border-t border-border px-4 py-3 text-xs\">\n      <p><strong>Token:</strong> {q.data.automatic ? \"created automatically, already switched on\" : \"set in the server secrets (not shown)\"}</p>\n      {q.data.automatic && (\n        <div className=\"flex flex-wrap items-center gap-2\">\n          <code className=\"min-w-0 flex-1 truncate font-mono text-[11px]\">{show ? q.data.token : \"•\".repeat(24)}</code>\n          <button type=\"button\" className={toolbarButtonClass} onClick={() => setShow(!show)}>{show ? \"Hide\" : \"Show\"}</button>\n          <CopyButton text={q.data.token} />\n          <button type=\"button\" className={toolbarButtonClass} disabled={rotate.isPending} onClick={() => { if (window.confirm(\"Create a new token? The old one stops working immediately, so update your monitoring tools.\")) rotate.mutate(); }}>New token</button>\n        </div>\n      )}\n      <p className=\"text-muted-foreground\">Send it in the header <code>x-webhook-token</code>. Example: <code>curl -X POST -H \"x-webhook-token: TOKEN\" -H \"content-type: application/json\" -d @alarm.json URL</code></p>\n    </div>\n  );\n}\n\n/** Which integrations and secrets are configured (never their values), plus ready-to-copy webhook URLs. */\n" },
  { file: F + "cloud-admin-extras.tsx", done: "<WebhookToken />",
    find: "        <p className=\"px-4 py-2 text-[11px] text-muted-foreground\">Send the header <code>x-webhook-token: &lt;your secret&gt;</code>",
    put: "        <WebhookToken />\n        <p className=\"px-4 py-2 text-[11px] text-muted-foreground\">Send the header <code>x-webhook-token: &lt;your secret&gt;</code>" },
  { file: F + "advanced-tools.tsx", done: "created automatically",
    find: "<span className=\"font-bold text-amber-600\">Off: set NMS_WEBHOOK_SECRET (16+ characters) in the server secrets</span>",
    put: "<span className=\"font-bold text-amber-600\">Starting up: the secret is created automatically on the next server start (or set NMS_WEBHOOK_SECRET). The Cloud Administrator sees the token under Integrations; it is created automatically.</span>" },
  { file: F + "cloud-admin-extras.tsx", done: "Starting up (automatic)",
    find: "\"Off: set NMS_WEBHOOK_SECRET (16+ characters)\"",
    put: "\"Starting up (automatic): restart the server once\"" },
];
const plan = [];
for (const e of edits) {
  const p = join(root, e.file); let s;
  try { s = readFileSync(p, "utf8"); } catch { console.error("Missing file: " + e.file); process.exit(1); }
  plan.push({ e, p, s });
}
const text = new Map(plan.map((x) => [x.p, x.s]));
const todo = [];
for (const { e, p } of plan) {
  const cur = text.get(p);
  if (cur.includes(e.done)) continue;
  if (cur.split(e.find).length !== 2) { console.error("Anchor not found exactly once; nothing written: " + e.file + " :: " + e.find.slice(0, 60)); process.exit(1); }
  text.set(p, cur.replace(e.find, e.put)); todo.push(e);
}
for (const [p, s] of text) writeFileSync(p, s);
console.log(todo.length ? `Phase 22: applied ${todo.length} edit(s).` : "Phase 22: already applied.");
