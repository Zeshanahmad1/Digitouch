# Digi-Touch Multi-Tenant Infrastructure & Host-Agent Guide

## 1. Architecture Overview
- **Cloud-Admin-ONLY Surface**: `/infrastructure` (UI wrapped in `<CloudOnly />`) and `/api/infra/*` (returns `404 Not Found` for all non-`superadmin` roles).
- **Database Tables (`lib/db/src/index.ts`)**: `tenants`, `firewall_profiles`, `servers`, `deployments`, `infra_events` (auto-ensured in PostgreSQL + compatible with in-memory test mode).
- **Zero Plaintext Secrets**: Host-agent HMAC shared secrets and tenant backup snapshots are encrypted with AES-256-GCM (`INFRA_VAULT_KEY`, derived via HKDF-SHA256) before persistence.
- **Deploy State Machine (Auto-Rollback on Failure)**:
  `create_firewall_profile` -> `verify_firewall_active` -> `create_server` -> `health_check` -> `attach_route` -> `active`. Any step failure automatically rolls back prior steps and marks deployment `rolled_back`.
- **Two Modes (Explicitly Badged Everywhere as `Simulated` or `Real`)**:
  - **Simulated (Dry-Run)**: Works out of the box with no VPS; validates slugs, CIDRs, resource limits, firewall evaluation, rollback, sleep/wake, and restore flows.
  - **Real (Host Agent)**: Sends allow-listed actions over HTTPS Cloudflare Tunnel to `host-agent/` signed with HMAC-SHA256 + timestamp (60s window) + single-use nonce.

---

## 2. Free VM + Cloudflare Install Steps

1. **Provision a Free Ubuntu/Debian VM** (e.g. Oracle Cloud Always Free ARM/AMD64 or AWS/GCP Free Tier VM).
   - Open only SSH (`22`) and HTTPS (`443`) restricted to Cloudflare IPs in cloud security group/NSG (leave port `9443` **closed** publicly!).
2. **Copy `host-agent/` onto the VM and run installer**:
   ```bash
   sudo bash host-agent/install.sh
   ```
   This installs Node.js, Docker, UFW (default deny incoming, Cloudflare IPs on 443), `cloudflared`, and starts `dt-host-agent.service` bound privately on `127.0.0.1:9443`.
3. **Create a Cloudflare Tunnel (`cloudflared`)**:
   - In Cloudflare Zero Trust -> Networks -> Tunnels -> Create Tunnel -> install connector token on VM.
   - Add Public Hostname `agent.<yourdomain.com>` -> Service `http://127.0.0.1:9443`.
   - Protect `agent.<yourdomain.com>` with Cloudflare Access (service token or IP allow-list for your main Digi-Touch server).
   - Add wildcard/per-tenant Public Hostname `*.<tenants-domain>` -> local ingress proxy / tenant container ports.
4. **Connect in Digi-Touch**:
   - Sign in as Cloud Administrator -> open **Infrastructure -> Host Agent & Provision**.
   - Enter Agent URL (`https://agent.<yourdomain.com>`), Key ID (`primary-vps-01`), Secret printed by `install.sh` (`/etc/dt-host-agent/hmac.secret`), and Base Domain.
   - Click **Save Host-Agent Config** -> **Test Host-Agent Connection**, verify green `Real` status, then switch mode to **Real**.

---

## 3. What Could NOT Be Verified Inside This Sandbox
- Real VPS / Ubuntu systemd unit execution, live `docker run` / `docker pause` / `docker stats`, and live `ufw` kernel rule insertion (verified dry-run / allow-listed validator paths and unit-tested `host-agent` HMAC + nonce guard locally; live VPS kernel/Docker execution requires your target VM).
- Live Cloudflare Zero Trust Tunnel (`cloudflared`) routing and DNS propagation for `https://<slug>.<domain>`.
- PostgreSQL DDL persistence under live `DATABASE_URL` (sandbox runs against the Drizzle in-memory store because external `DATABASE_URL` is not configured here).
