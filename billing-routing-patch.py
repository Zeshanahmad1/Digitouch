#!/usr/bin/env python3
"""Adds the Billing & Routing page (/billing-routing) to App.tsx for CEO, admin, super_admin and superadmin, and mounts the
/billing API router in api-server/src/routes/index.ts. Safe to re-run; it replaces any earlier version of this patch."""
import re, sys
P = "artifacts/operation-database-system/src/App.tsx"
a = open(P, encoding="utf-8").read()

def rep(old, new):
    global a
    if a.count(old) != 1:
        sys.exit("PATCH FAILED: anchor not found exactly once:\n" + old[:140])
    a = a.replace(old, new, 1)

GROUP = '      { id: "billing-routing", label: "Billing & Routing", icon: Table2, items: ["/billing-routing"] },\n'

# ---- 1. strip any earlier version ----
a = a.replace('const CarrierBilling = lazy(() => import("@/components/carrier-billing"));\n', "")
a = re.sub(r'  \{ href: "/billing-routing", label: "Billing & Routing", icon: Table2[^\n]*\},\n', "", a)
a = a.replace(GROUP, "")
a = re.sub(r'        <Route\n          path="/billing-routing"\n.*?\n        />\n', "", a, flags=re.S)
a = a.replace('"/customers", "/billing-routing", "/profile"]', '"/customers", "/profile"]')
a = re.sub(r'/\*\* Billing & Routing: [^\n]*\*/\nfunction BillingAccess\(.*?\n}\n\n', "", a, flags=re.S)

# ---- 2. apply ----
rep('const CustomersCenter = lazy(() => import("@/components/customers-center"));\n',
    'const CustomersCenter = lazy(() => import("@/components/customers-center"));\nconst CarrierBilling = lazy(() => import("@/components/carrier-billing"));\n')
# no role flag on purpose: visibility comes from the role groups below; the route guard is the real gate
rep('  { href: "/customers", label: "Customers", icon: Contact, cloudOnly: true },\n',
    '  { href: "/customers", label: "Customers", icon: Contact, cloudOnly: true },\n'
    '  { href: "/billing-routing", label: "Billing & Routing", icon: Table2 },\n')
rep('/** Executive dashboard: CEO, Senior Operations Manager and Cloud Administrator only. */\n',
    '''/** Billing & Routing: CEO, admin, Senior Operations Manager and Cloud Administrator only. */
function BillingAccess({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return member?.isAdmin || member?.role === "ceo" ? <>{children}</> : <NotFound />;
}

/** Executive dashboard: CEO, Senior Operations Manager and Cloud Administrator only. */
''')
rep('''        <Route
          path="/profile"
          component={() => (''', '''        <Route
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
          path="/profile"
          component={() => (''')
TAIL = '      translation, communication, workspace,\n    ];\n  }\n\n'
for nxt in ('  if (role === "superadmin") {', '  if (role === "super_admin") {', '  if (role === "admin") {', '  // NOC agents and other team members.'):
    rep(TAIL + nxt, GROUP + TAIL + nxt)

open(P, "w", encoding="utf-8").write(a)
print("App.tsx patched: /billing-routing for ceo, admin, super_admin and superadmin")

# ---- API router: mount /billing/* after the app-requests router (member middleware already ran) ----
R = "artifacts/api-server/src/routes/index.ts"
r = open(R, encoding="utf-8").read()
if 'import billingRouter from "./billing";' not in r:
    imp = 'import appRequestsRouter from "./app-requests";\n'
    use = 'router.use(appRequestsRouter);\n'
    if r.count(imp) != 1 or r.count(use) != 1:
        sys.exit("PATCH FAILED: could not find the appRequestsRouter lines in routes/index.ts")
    r = r.replace(imp, imp + 'import billingRouter from "./billing";\n', 1).replace(use, use + 'router.use(billingRouter);\n', 1)
    open(R, "w", encoding="utf-8").write(r)
    print("routes/index.ts patched: /billing API mounted")
else:
    print("routes/index.ts already patched")
