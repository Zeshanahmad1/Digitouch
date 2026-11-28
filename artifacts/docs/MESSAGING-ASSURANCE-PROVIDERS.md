# Messaging Assurance: Providers, "Send using", Test scope table (Phase 28)

## Who can send through what
Every campaign has **Send using** (step 3 of the form). The list shows only options that are valid for the person:
- **Company default gateway**: the one set in the server secrets (shown only if it is configured).
- **Company SIM node**: an enrolled, switched-on Android node (SMS only), with its online status.
- **My provider**: your own SMS or voice account, saved under *Providers*. Only you can see or use it.
- **Company provider**: saved by an Admin; everybody who can create campaigns may use it.

A provider you choose REPLACES the server secrets for that send. Without a valid provider you can never fall back onto the company's keys.

## Providers tab
- **Add**: choose the type (SMS HTTP API, Twilio voice, generic voice HTTP API), name, address, token, optional sender ID and request body.
- **Roles**: personal providers for NOC L2 and above, Supervisor, Fraud Analyst, Ops Manager, Admin. NOC L1 uses company options. Company providers need Integrations or Configure.
- **Test connection** only asks the provider whether the credentials work. It never sends a message or places a call.
- **Switch off / Delete**: a switched-off or deleted provider stops being usable at once; campaigns that used it report "Not run" (never silently use another one). Delete also overwrites the stored token.
- **Oversight**: managers can see who connected what (never a token) and switch it off.

## Security
- Tokens are encrypted (AES-256-GCM) before they are stored and are never returned to the browser (only ••••1234). **Without the server secret `ASSURANCE_VAULT_KEY` (32+ random characters) nothing is saved.** The INJECT script prints a fresh key if it is missing. Changing the key makes saved tokens unreadable (re-enter them).
- API addresses go through the same private-network guard as every other integration.
- Each provider is limited to 60 sends a minute.
- Test scope still applies to every source: a number that is not approved is refused before any provider is touched.
- Every add, edit, switch, delete, test and receipt-secret change is in the audit trail.

## Delivery receipts for your own provider
Each provider has its own address, `…/api/v1/assurance/webhook/c/<id>/sms` or `/voice`, and its own secret (shown once when added, renewable). Send it as `x-webhook-token` (or sign the body: HMAC-SHA256, `x-signature: sha256=…`). Twilio calls need nothing extra: they are verified with your own Auth Token (set `PUBLIC_APP_URL`, https). A receipt on one provider's address can only change tests sent through that same provider.

## Test scope table
Search, type chips with counts, status filter (Active / Expired / Withdrawn), edit note and expiry, withdraw one or many, remove a withdrawn row from the table, bulk approve with a recorded confirmation. Editing never changes the approved value (that is a new approval).

## Limits
- Delete cannot erase old history rows (the store is append-only); the token itself is overwritten and the old sealed copies are useless once the vault key is changed.
- Caller IDs are still approved by hand in Test scope; automatic verification from the provider is Phase 29.
