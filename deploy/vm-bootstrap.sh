#!/usr/bin/env bash
# Idempotent-ish bootstrap for an Ubuntu/Debian VM (Oracle Always Free Ampere A1,
# cheap VPS, or home server). Installs Docker Engine + the Compose plugin from
# Docker's official apt repository, enables the Docker service, and prints next
# steps. It does NOT open firewall ports, edit SSH config, create users, touch
# existing data, or require/store any secrets.
#
# Usage:
#   ./deploy/vm-bootstrap.sh          # or: sudo ./deploy/vm-bootstrap.sh
set -euo pipefail

if [ -r /etc/os-release ]; then
  # shellcheck disable=SC1091
  . /etc/os-release
else
  echo "Cannot read /etc/os-release; supports Ubuntu/Debian only." >&2
  exit 1
fi

case "${ID:-}" in
  ubuntu|debian) ;;
  *)
    echo "Unsupported distro '${ID:-unknown}'. This script supports Ubuntu/Debian only." >&2
    exit 1
    ;;
esac

SUDO=""
if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  if command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  else
    echo "Run as root or install sudo." >&2
    exit 1
  fi
fi

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  echo "Docker and Compose plugin already installed: $(docker --version); $(docker compose version)"
else
  echo "Installing Docker Engine + Compose plugin for ${PRETTY_NAME:-$ID}..."
  $SUDO apt-get update -y
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl gnupg

  $SUDO install -m 0755 -d /etc/apt/keyrings
  if [ ! -s /etc/apt/keyrings/docker.asc ]; then
    curl -fsSL "https://download.docker.com/linux/${ID}/gpg" | $SUDO tee /etc/apt/keyrings/docker.asc >/dev/null
    $SUDO chmod a+r /etc/apt/keyrings/docker.asc
  fi

  ARCH="$(dpkg --print-architecture)"
  echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
    | $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null

  $SUDO apt-get update -y
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y \
    docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  echo "Docker Engine + Compose plugin installed."
fi

if command -v systemctl >/dev/null 2>&1; then
  $SUDO systemctl enable --now docker >/dev/null 2>&1 \
    || echo "Note: could not enable/start docker via systemctl; start it manually." >&2
fi

if [ -n "${SUDO_USER:-}" ] && id "${SUDO_USER}" >/dev/null 2>&1; then
  if ! id -nG "${SUDO_USER}" | tr ' ' '\n' | grep -qx docker; then
    $SUDO usermod -aG docker "${SUDO_USER}" || true
    echo "Added ${SUDO_USER} to the docker group (log out/in or run 'newgrp docker' to use docker without sudo)."
  fi
fi

cat <<'NEXT'
Next steps:
  1. Put this repository on the VM (e.g. /opt/how-screwed) and cd into deploy/.
     A clean git clone is fine: the root Dockerfile downloads the git-ignored
     baked archives during the image build and sets CACHE_DIR=/data/cache.
  2. cp .env.example .env   # set DOMAIN=your.domain (DNS A/AAAA -> VM public IP)
  3. In your cloud security list / NSG / firewall allow inbound TCP 80 and 443
     (and UDP 443 for HTTP/3). Keep SSH (22) restricted to your IP; do NOT expose
     8787 publicly (it is bound to 127.0.0.1 only).
  4. Start with automatic HTTPS:
       docker compose --profile proxy up -d --build
     Or app-only behind Cloudflare Tunnel:
       docker compose up -d --build
  5. Verify health and a cached report:
       curl -fsS http://127.0.0.1:8787/api/health
       curl -fsS "http://127.0.0.1:8787/api/report?lat=51.5074&lon=-0.1278&name=London&year=2050&scenario=ssp370" >/dev/null
  6. Prewarm the 10 demo cities (paced, from the repo root):
       ./deploy/prewarm.sh
  7. Logs / updates:
       docker compose logs -f app caddy
       git pull && docker compose --profile proxy up -d --build
  8. Review the pre-launch checklist in deploy/README.md (tune RATE_LIMIT_PER_MIN /
     TRUST_PROXY, verify the persistent /data/cache volume, upstream quotas/licences,
     privacy/terms, no secrets).
NEXT
