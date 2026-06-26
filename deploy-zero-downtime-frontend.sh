#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/home/harsh/Desktop/DASHBOARD/dashboardportal/letters/frontend"
SITE_CONF="/etc/nginx/sites-available/letterdemo.surbhi.net"
UPSTREAM_NAME="letters_frontend"
DOMAIN="letterdemo.surbhi.net"
PORT_A="3003"
PORT_B="3004"
HEALTH_PATH="/"

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"
}

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing required command: $1" >&2
    exit 1
  fi
}

get_active_port() {
  sudo awk -v u="$UPSTREAM_NAME" '
    $0 ~ "^upstream[[:space:]]+"u"[[:space:]]*\\{" { in_upstream=1; next }
    in_upstream && $0 ~ /server[[:space:]]+127\\.0\\.0\\.1:[0-9]+;/ {
      gsub(/[^0-9]/, "", $0)
      print $0
      exit
    }
    in_upstream && $0 ~ /^}/ { in_upstream=0 }
  ' "$SITE_CONF"
}

set_upstream_port() {
  local new_port="$1"
  local tmp
  tmp="$(mktemp)"

  sudo env UPSTREAM_NAME="$UPSTREAM_NAME" NEW_PORT="$new_port" perl -0777 -pe '
    my $u = $ENV{"UPSTREAM_NAME"};
    my $p = $ENV{"NEW_PORT"};
    my $re = qr/(upstream\s+\Q$u\E\s*\{\s*server\s+127\.0\.0\.1:)(\d+)(;\s*\})/s;
    if ($_ !~ $re) {
      exit 2;
    }
    s/$re/${1}${p}${3}/s;
  ' "$SITE_CONF" > "$tmp" || {
    rm -f "$tmp"
    echo "Failed to update upstream block in $SITE_CONF" >&2
    exit 1
  }

  sudo cp "$tmp" "$SITE_CONF"
  rm -f "$tmp"
}

wait_for_local_health() {
  local port="$1"
  local attempts=30
  local i

  for ((i=1; i<=attempts; i++)); do
    if curl -fsS "http://127.0.0.1:${port}${HEALTH_PATH}" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done

  return 1
}

main() {
  require_cmd npm
  require_cmd pm2
  require_cmd curl
  require_cmd nginx

  if [[ ! -d "$APP_DIR" ]]; then
    echo "Frontend directory not found: $APP_DIR" >&2
    exit 1
  fi

  if [[ ! -f "$SITE_CONF" ]]; then
    echo "Nginx site config not found: $SITE_CONF" >&2
    exit 1
  fi

  local active_port
  active_port="$(get_active_port || true)"
  if [[ "$active_port" != "$PORT_A" && "$active_port" != "$PORT_B" ]]; then
    active_port="$PORT_A"
  fi

  local standby_port
  if [[ "$active_port" == "$PORT_A" ]]; then
    standby_port="$PORT_B"
  else
    standby_port="$PORT_A"
  fi

  local active_name="letterdemo-frontend-${active_port}"
  local standby_name="letterdemo-frontend-${standby_port}"

  log "Active nginx frontend port: $active_port"
  log "Deploying standby frontend on: $standby_port"

  log "Building frontend..."
  (cd "$APP_DIR" && npm run build)

  log "Starting standby process: $standby_name"
  pm2 delete "$standby_name" >/dev/null 2>&1 || true
  pm2 start npm --name "$standby_name" --cwd "$APP_DIR" -- run preview -- --host 0.0.0.0 --port "$standby_port"

  log "Waiting for standby health check..."
  if ! wait_for_local_health "$standby_port"; then
    echo "Standby health check failed on port $standby_port" >&2
    pm2 logs "$standby_name" --lines 80 --nostream || true
    exit 1
  fi

  local backup_conf="${SITE_CONF}.bak_$(date +%Y%m%d_%H%M%S)"
  log "Backing up nginx config to $backup_conf"
  sudo cp "$SITE_CONF" "$backup_conf"

  log "Switching nginx upstream to port $standby_port"
  set_upstream_port "$standby_port"

  log "Validating nginx config"
  sudo nginx -t

  log "Reloading nginx"
  sudo systemctl reload nginx

  log "Validating public endpoint"
  curl -fsS -I -k --resolve "${DOMAIN}:443:127.0.0.1" "https://${DOMAIN}/" >/dev/null

  log "Stopping old frontend process(es)"
  pm2 delete "$active_name" >/dev/null 2>&1 || true
  pm2 delete letterdemo-frontend >/dev/null 2>&1 || true

  log "Saving PM2 process list"
  pm2 save

  log "Deployment completed. Live frontend is on port $standby_port ($standby_name)."
  pm2 list
}

main "$@"
