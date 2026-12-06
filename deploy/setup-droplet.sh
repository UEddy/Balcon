#!/usr/bin/env bash
# One-time droplet setup. Runs ON THE DROPLET as root:
#   sudo bash setup-droplet.sh <droplet IPv4>
# Installs Node 24.23.0 (checksum verified), Caddy from Ubuntu, a 'balcon'
# system user, the systemd unit and the Caddyfile. It creates
# /etc/balcon/backend.env with variable names only: you fill in the values.
set -euo pipefail
IP="${1:?usage: setup-droplet.sh <droplet IPv4>}"
[[ "$IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { echo "not an IPv4 address: $IP"; exit 1; }
HOST="${IP//./-}.sslip.io"
NODE_VERSION=24.23.0
HERE="$(cd "$(dirname "$0")" && pwd)"

. /etc/os-release
[ "$ID" = ubuntu ] && [ "$VERSION_ID" = "24.04" ] || { echo "expected Ubuntu 24.04, found $PRETTY_NAME; stopping"; exit 1; }

echo "== DNS: $HOST must resolve to $IP"
resolved="$(getent ahostsv4 "$HOST" | awk 'NR==1{print $1}')"
[ "$resolved" = "$IP" ] || { echo "$HOST resolves to '${resolved:-nothing}', not $IP; stopping"; exit 1; }

echo "== Swap: 1 GiB swap file if there is none (512 MB RAM is tight for npm ci)"
if [ -z "$(swapon --show)" ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== Packages"
apt-get update
apt-get install -y caddy curl xz-utils ca-certificates openssl ufw
caddy version

echo "== Node $NODE_VERSION"
if [ "$(/opt/node/bin/node --version 2>/dev/null)" != "v$NODE_VERSION" ]; then
  tmp="$(mktemp -d)"
  tarball="node-v$NODE_VERSION-linux-x64.tar.xz"
  curl -fsSL -o "$tmp/$tarball" "https://nodejs.org/dist/v$NODE_VERSION/$tarball"
  curl -fsSL -o "$tmp/SHASUMS256.txt" "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt"
  (cd "$tmp" && grep " $tarball\$" SHASUMS256.txt | sha256sum -c -)
  rm -rf /opt/node && mkdir -p /opt/node
  tar -xJf "$tmp/$tarball" -C /opt/node --strip-components=1
  rm -rf "$tmp"
fi
/opt/node/bin/node --version

echo "== User and directories"
id balcon >/dev/null 2>&1 || useradd --system --home /var/lib/balcon --shell /usr/sbin/nologin balcon
install -d -o balcon -g balcon -m 700 /var/lib/balcon
install -d -o root -g root -m 755 /opt/balcon /opt/balcon/releases
install -d -o root -g balcon -m 750 /etc/balcon
if [ ! -f /etc/balcon/backend.env ]; then
  install -o root -g balcon -m 640 "$HERE/../.env.example" /etc/balcon/backend.env
  echo "Created /etc/balcon/backend.env with names only. Fill in the values with: sudo nano /etc/balcon/backend.env"
fi
install -m 755 "$HERE/deploy.sh" /opt/balcon/deploy.sh
install -m 644 "$HERE/backup.mjs" /opt/balcon/backup.mjs
if [ ! -f /etc/balcon/backup.env ]; then
  install -o root -g root -m 600 /dev/null /etc/balcon/backup.env
  printf '%s\n' "# Nightly encrypted backup. Keep a copy of the key off the droplet." "BALCON_BACKUP_KEY=" "BALCON_BACKUP_DIR=" "BALCON_BACKUP_KEEP=30" > /etc/balcon/backup.env
  echo "Created /etc/balcon/backup.env with names only. Fill it in with: sudo nano /etc/balcon/backup.env"
fi

echo "== systemd unit"
install -m 644 "$HERE/balcon-backend.service" /etc/systemd/system/balcon-backend.service
install -m 644 "$HERE/balcon-backup.service" /etc/systemd/system/balcon-backup.service
install -m 644 "$HERE/balcon-backup.timer" /etc/systemd/system/balcon-backup.timer
systemctl daemon-reload
systemctl enable balcon-backend
systemctl enable --now balcon-backup.timer

echo "== Firewall: SSH, and 80/443 for Caddy (80 is needed for the certificate challenge)"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status

echo "== Caddy for $HOST"
sed "s/BALCON_API_HOST/$HOST/" "$HERE/Caddyfile" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl restart caddy

echo "== Certificate: must come from Let's Encrypt"
issuer=""
for _ in $(seq 1 30); do
  issuer="$(echo | openssl s_client -connect "$HOST:443" -servername "$HOST" 2>/dev/null | openssl x509 -noout -issuer 2>/dev/null || true)"
  [ -n "$issuer" ] && break
  sleep 4
done
if ! grep -q "Let's Encrypt" <<<"$issuer"; then
  echo "STOP: no Let's Encrypt certificate for $HOST (issuer: '${issuer:-none}')."
  echo "Caddy log:"; journalctl -u caddy -n 40 --no-pager
  exit 1
fi
echo "Certificate issuer: $issuer"

echo "Done. API host for vercel.json: $HOST"
echo "Backups run nightly once /etc/balcon/backup.env is filled in; test one with: sudo systemctl start balcon-backup && journalctl -u balcon-backup -n 5"
echo "Next: fill /etc/balcon/backend.env, then run: sudo /opt/balcon/deploy.sh <release tag>"
