#!/usr/bin/env bash
set -euo pipefail

# Digi-Touch Host Agent Installer (Ubuntu/Debian Free VM + Docker + UFW + Cloudflare Tunnel)
# Run as root (sudo bash install.sh)

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Please run as root: sudo bash install.sh" >&2
  exit 1
fi

AGENT_DIR="/opt/dt-host-agent"
CONFIG_DIR="/etc/dt-host-agent"
KEY_ID="${HOST_AGENT_KEY_ID:-primary-vps-01}"
PORT="${HOST_AGENT_PORT:-9443}"

echo "[1/6] Installing Node.js 20+, Docker, UFW, and curl..."
apt-get update -y
apt-get install -y curl ca-certificates gnupg ufw docker.io
systemctl enable --now docker

echo "[2/6] Configuring UFW baseline (default deny, SSH + Cloudflare HTTPS 443)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
# Allow Cloudflare IPv4 ranges on 443 only
for cidr in \
  173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 \
  141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 \
  197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 \
  104.24.0.0/14 172.64.0.0/13 131.0.72.0/22; do
  ufw allow from "$cidr" to any port 443 proto tcp
done
ufw --force enable

echo "[3/6] Installing Cloudflare Tunnel (cloudflared)..."
if ! command -v cloudflared >/dev/null 2>&1; then
  ARCH="$(dpkg --print-architecture)"
  curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${ARCH}.deb" -o /tmp/cloudflared.deb
  dpkg -i /tmp/cloudflared.deb
  rm -f /tmp/cloudflared.deb
fi

echo "[4/6] Copying host-agent files to ${AGENT_DIR}..."
mkdir -p "${AGENT_DIR}" "${CONFIG_DIR}/firewalls" "${CONFIG_DIR}/routes"
cp -f "$(dirname "$0")/package.json" "${AGENT_DIR}/package.json"
cp -f "$(dirname "$0")/auth.mjs" "${AGENT_DIR}/auth.mjs"
cp -f "$(dirname "$0")/actions.mjs" "${AGENT_DIR}/actions.mjs"
cp -f "$(dirname "$0")/server.mjs" "${AGENT_DIR}/server.mjs"

if [[ ! -f "${CONFIG_DIR}/hmac.secret" ]]; then
  openssl rand -hex 32 > "${CONFIG_DIR}/hmac.secret"
  chmod 600 "${CONFIG_DIR}/hmac.secret"
fi

echo "[5/6] Installing systemd unit dt-host-agent.service (loopback 127.0.0.1:${PORT} only)..."
cat > /etc/systemd/system/dt-host-agent.service <<EOF
[Unit]
Description=Digi-Touch Allow-Listed VPS Host Agent
After=network.target docker.service
Requires=docker.service

[Service]
Type=simple
WorkingDirectory=${AGENT_DIR}
Environment=HOST_AGENT_BIND=127.0.0.1
Environment=HOST_AGENT_PORT=${PORT}
Environment=HOST_AGENT_KEY_ID=${KEY_ID}
Environment=HOST_AGENT_SECRET_FILE=${CONFIG_DIR}/hmac.secret
Environment=HOST_AGENT_STATE_DIR=${CONFIG_DIR}/firewalls
Environment=HOST_AGENT_ROUTES_DIR=${CONFIG_DIR}/routes
ExecStart=/usr/bin/node ${AGENT_DIR}/server.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now dt-host-agent

echo "[6/6] Host agent setup complete!"
echo "Key ID: ${KEY_ID}"
echo "Secret file (${CONFIG_DIR}/hmac.secret) — paste into Cloud Admin -> Infrastructure -> Host Agent Settings:"
cat "${CONFIG_DIR}/hmac.secret"
echo ""
echo "Next: Point a Cloudflare Tunnel ingress hostname (e.g. agent.yourdomain.com) -> http://127.0.0.1:${PORT}"
