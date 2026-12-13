#!/usr/bin/env bash
# Deploy / update Ipang Invoice Generator di server Ubuntu (Docker + optional Caddy HTTPS).
# Pemakaian:
#   bash deploy.sh
#   # atau langsung dari GitHub:
#   curl -fsSL https://raw.githubusercontent.com/ipangpangeran/invoice_generator/main/deploy.sh | bash

set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/ipangpangeran/invoice_generator.git}"
BRANCH="${BRANCH:-main}"
APP_DIR="${APP_DIR:-/opt/invoice-generator}"

SUDO=""
if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  SUDO="sudo"
fi

log() { printf '\n==> %s\n' "$1"; }

# 1. Pastikan git & curl tersedia
if ! command -v git >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then
  log "Menginstall git & curl..."
  $SUDO apt-get update -qq
  $SUDO apt-get install -y -qq git curl ca-certificates
fi

# 2. Install Docker & Docker Compose plugin jika belum ada
if ! command -v docker >/dev/null 2>&1; then
  log "Menginstall Docker..."
  curl -fsSL https://get.docker.com | $SUDO sh
  $SUDO systemctl enable --now docker
  if [ -n "$SUDO" ]; then
    $SUDO usermod -aG docker "$USER" || true
  fi
fi

# Gunakan sudo untuk docker jika user saat ini belum punya akses socket docker
DOCKER="docker"
if ! docker info >/dev/null 2>&1; then
  DOCKER="$SUDO docker"
fi

if ! $DOCKER compose version >/dev/null 2>&1; then
  log "Menginstall docker-compose-plugin..."
  $SUDO apt-get update -qq
  $SUDO apt-get install -y -qq docker-compose-plugin
fi

# 3. Clone atau update repository
if [ -d "$APP_DIR/.git" ]; then
  log "Mengupdate repository di $APP_DIR..."
  git -C "$APP_DIR" fetch origin "$BRANCH"
  git -C "$APP_DIR" checkout "$BRANCH"
  git -C "$APP_DIR" pull --ff-only origin "$BRANCH"
else
  log "Mengclone repository ke $APP_DIR..."
  $SUDO mkdir -p "$(dirname "$APP_DIR")"
  if [ -n "$SUDO" ] && [ ! -w "$(dirname "$APP_DIR")" ]; then
    $SUDO git clone -b "$BRANCH" "$REPO_URL" "$APP_DIR"
    $SUDO chown -R "$USER:$USER" "$APP_DIR"
  else
    git clone -b "$BRANCH" "$REPO_URL" "$APP_DIR"
  fi
fi

cd "$APP_DIR"
mkdir -p data

# 4. Buat file .env jika belum ada
if [ ! -f .env ]; then
  log "Konfigurasi awal (.env)..."
  ADMIN_USER="${ADMIN_USERNAME:-admin}"
  ADMIN_PASS="${ADMIN_PASSWORD:-}"
  APP_DOMAIN="${DOMAIN:-}"

  if [ -t 0 ] || [ -e /dev/tty ]; then
    if [ -z "$ADMIN_PASS" ]; then
      printf "Username admin [admin]: "
      read -r input_user </dev/tty || true
      ADMIN_USER="${input_user:-$ADMIN_USER}"

      printf "Password admin (kosongkan untuk generate acak): "
      read -rs input_pass </dev/tty || true
      printf '\n'
      ADMIN_PASS="${input_pass:-}"
    fi
    if [ -z "$APP_DOMAIN" ]; then
      printf "Domain untuk HTTPS otomatis (kosongkan jika pakai reverse proxy sendiri / lokal): "
      read -r input_domain </dev/tty || true
      APP_DOMAIN="${input_domain:-}"
    fi
  fi

  if [ -z "$ADMIN_PASS" ]; then
    ADMIN_PASS="$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 16)"
    GENERATED_PASS="$ADMIN_PASS"
  fi

  cat > .env <<EOF
ADMIN_USERNAME=${ADMIN_USER}
ADMIN_PASSWORD=${ADMIN_PASS}
DOMAIN=${APP_DOMAIN}
EOF
  chmod 600 .env
fi

# Baca DOMAIN & APP_PORT dari .env
APP_DOMAIN="$(grep -E '^DOMAIN=' .env | head -n1 | cut -d= -f2- | tr -d '[:space:]' || true)"
HOST_PORT="$(grep -E '^APP_PORT=' .env | head -n1 | cut -d= -f2- | tr -d '[:space:]' || true)"
HOST_PORT="${HOST_PORT:-4444}"

# 5. Buka port 80/443 jika UFW aktif dan pakai Caddy HTTPS
if [ -n "$APP_DOMAIN" ] && command -v ufw >/dev/null 2>&1; then
  if $SUDO ufw status | grep -q "Status: active"; then
    log "Membuka port 80 & 443 di UFW..."
    $SUDO ufw allow 80/tcp >/dev/null
    $SUDO ufw allow 443/tcp >/dev/null
  fi
fi

# 6. Build & jalankan container
log "Build & start container Docker..."
if [ -n "$APP_DOMAIN" ]; then
  $DOCKER compose --profile https up -d --build
else
  $DOCKER compose up -d --build
fi

log "Status container:"
$DOCKER compose ps

printf '\n==================================================\n'
printf ' Deploy selesai!\n'
if [ -n "$APP_DOMAIN" ]; then
  printf ' URL      : https://%s\n' "$APP_DOMAIN"
else
  printf ' URL      : http://127.0.0.1:%s (arahkan reverse proxy ke port ini)\n' "$HOST_PORT"
fi
if [ -n "${GENERATED_PASS:-}" ]; then
  printf ' Username : %s\n' "${ADMIN_USER:-admin}"
  printf ' Password : %s (simpan password ini!)\n' "$GENERATED_PASS"
fi
printf ' Folder   : %s\n' "$APP_DIR"
printf '==================================================\n'
