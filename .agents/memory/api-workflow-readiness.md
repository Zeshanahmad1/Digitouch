---
name: API workflow readiness
description: Verify managed API workflows actually serve requests after a restart.
---

A managed workflow restart can report success even when the command exits without opening its configured port. Confirm that the workflow remains running, exposes its expected port, and responds on `/api/healthz`.

**Why:** The API startup command completed without error while building a route aggregator rather than starting Express, so the restart result alone looked healthy even though the web app received Bad Gateway.

**How to apply:** After changing the API entrypoint or build target, inspect workflow status and curl the health endpoint before declaring the service ready.