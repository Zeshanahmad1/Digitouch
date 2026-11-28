# Network Testing & Messaging Assurance (built in phases)

Phase 24 (this one): foundation. Menu: Monitoring > Messaging Assurance.

## Access (no new accounts, no new roles)
| Profile | Comes from | Permissions |
|---|---|---|
| NOC L1 / L2 / L3 | role member + NOC level | L1: view, create, execute. L2: + investigate. L3: + export |
| NOC Supervisor | member + granted profile | L3 + approve |
| Security / Fraud Analyst | member + granted profile | view, create, investigate, export, financial |
| Operations Manager | role admin | all except integrations and users |
| Admin | role super_admin | all |
| Cloud Admin | role superadmin | all |
| Director / CEO | role director / ceo | view, approve, export, financial (+ investigate for Director) |
Read-only, Finance and HR accounts have no access. Grants are made in Messaging Assurance > Access (Admin and Cloud Admin).

## Test scope
Only approved numbers, SIMs, endpoints, senders and environments can be tested (Test scope tab). Approvals can expire and be withdrawn. Later phases refuse anything outside this list.

## Integrations
Credentials stay in the server secrets (Replit Secrets). The page shows only the secret NAMES and whether they are set. "Connected" appears only after a real health check passes (Phase 25 adds the Test buttons).

## Audit
Every approval, withdrawal, setting and access change is written to a hash-chained trail; Audit tab shows whether the chain is intact.

## Data
Stored as append-only rows in the existing record store (entities `assurance-*`); no SQL migration, nothing is overwritten.
