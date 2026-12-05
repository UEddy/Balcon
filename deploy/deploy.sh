#!/usr/bin/env bash
# Deploys a backend release built by CI. Runs ON THE DROPLET as root:
#   sudo /opt/balcon/deploy.sh backend-<commit>
# Downloads the release tarball from GitHub, checks its SHA-256, installs
# runtime packages without install scripts, switches the 'current' link,
# restarts the service and checks /api/health on 127.0.0.1.
set -euo pipefail
TAG="${1:?usage: deploy.sh <release tag, e.g. backend-1a2b3c4>}"
[[ "$TAG" =~ ^backend-[0-9a-f]{7,40}$ ]] || { echo "bad tag: $TAG"; exit 1; }
BASE="https://github.com/UEddy/Balcon/releases/download/$TAG"
DEST="/opt/balcon/releases/$TAG"
export PATH="/opt/node/bin:$PATH"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/balcon-backend.tgz" "$BASE/balcon-backend.tgz"
curl -fsSL -o "$tmp/balcon-backend.tgz.sha256" "$BASE/balcon-backend.tgz.sha256"
(cd "$tmp" && sha256sum -c balcon-backend.tgz.sha256)

rm -rf "$DEST" && mkdir -p "$DEST"
tar -xzf "$tmp/balcon-backend.tgz" -C "$DEST"
(cd "$DEST" && npm ci --omit=dev --ignore-scripts --no-audit -w services/backend)
chown -R root:root "$DEST"

ln -sfn "$DEST" /opt/balcon/current.new && mv -T /opt/balcon/current.new /opt/balcon/current
systemctl restart balcon-backend

port="$(grep -E '^BALCON_HTTP_PORT=' /etc/balcon/backend.env | cut -d= -f2)"
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${port:-8080}/api/health" >/dev/null 2>&1; then
    echo "Deployed $TAG: health ok"
    exit 0
  fi
  sleep 1
done
echo "Health check failed. Logs: journalctl -u balcon-backend -n 50 --no-pager"
exit 1
