# Digi-Touch Host Agent (`host-agent/`)

Lightweight allow-listed VPS daemon for executing tenant container, firewall, and route operations over a private Cloudflare Tunnel (`127.0.0.1:9443`).

## Security Properties
- Listens privately on `127.0.0.1:9443` (never exposed directly on public interfaces).
- Verifies **HMAC-SHA256** (`X-Infra-Signature`), **Key ID** (`X-Infra-Key-Id`), **Timestamp** (`X-Infra-Timestamp`, 60s window), and **Single-Use Nonce** (`X-Infra-Nonce`, anti-replay cache) on every request.
- Uses `execFile` (`shell: false`) with strict slug, CIDR, port, and bounded resource checks. No arbitrary shell command endpoint exists.

## Quick Install on Free Ubuntu/Debian VM
```bash
sudo bash host-agent/install.sh
```
See root `INFRA-README.md` for full Oracle Cloud Always Free VM + Cloudflare Tunnel + DNS steps.
