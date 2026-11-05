# NOC Live Wiring — Current Project Patch

This patch keeps the existing project structure and modifies only missing/incomplete/disconnected pieces required for the requested live NOC workflow.

## Key fixes

- Customer complaints are NOC-first instead of being described/routed as direct Cloud Administrator intake.
- Existing NOC router/engine remains the canonical routing layer.
- Existing operational teams (NOC Operations, Network Operations, Security Operations, Cloud Operations, Infrastructure, Service Desk) remain usable through the existing router.
- Customer Portal and Support Email continue to feed the same canonical ticket model.
- Existing email follow-ups update the same ticket/thread.
- Customer-facing ticket email/reply paths now carry a real Portal CTA using the canonical portal tracking token/URL mechanism.
- NOC ticket detail, complaint detail, support ticket detail, and management ticket detail expose the Portal CTA when a track URL is available.
- Existing NOC escalation supports next NOC level and management targets (Admin, Super Admin, Cloud Admin) while retaining the same ticket.
- NOC metadata/routing configuration is accessible to management roles where appropriate; Cloud Administrator retains top-level authority.
- Cloud Administrator-only page access is protected by both navigation gating and route-level permission checks already present in the current architecture.
- Existing canonical profile/role/NOC level/designation/team management is preserved; user-facing "Team member" labels in runtime source were normalized to NOC terminology without changing the underlying `team-member` persistence entity.
- Existing NOC Shift & Duty system remains the canonical scheduler and supports email + internal notifications from the same schedule record.
- Sidebar was reorganized into compact module groups using existing routes/components rather than creating a second navigation system.

## Replit inject/build

From the Replit workspace root, after placing/unzipping this artifact into `artifacts/`, run:

```bash
bash artifacts/NOC-LIVE-INJECT-BUILD.sh
```

The script uses the existing workspace and runs dependency installation, API typecheck/build, frontend typecheck/build, and optionally the existing mockup-sandbox typecheck/build if that workspace is present.
