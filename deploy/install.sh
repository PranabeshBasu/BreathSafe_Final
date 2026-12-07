#!/usr/bin/env bash
# Install the BreathSafe backend + frontend + TV as per-user systemd services.
#
# They keep running after you close SSH and they start automatically on boot
# (systemd user lingering is enabled for this account).
#
# Usage:  ./deploy/install.sh
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
SERVICES=(breathsafe-backend breathsafe-frontend breathsafe-tv)

chmod +x "$PROJECT_DIR/deploy/run-node.sh"

echo "Project:   $PROJECT_DIR"
echo "Unit dir:  $UNIT_DIR"

mkdir -p "$UNIT_DIR"

for svc in "${SERVICES[@]}"; do
  sed "s|@PROJECT_DIR@|$PROJECT_DIR|g" \
    "$PROJECT_DIR/deploy/$svc.service" > "$UNIT_DIR/$svc.service"
  echo "installed $UNIT_DIR/$svc.service"
done

# Lingering keeps the user's services alive without an SSH/login session and
# starts them at boot.
if ! loginctl show-user "$USER" 2>/dev/null | grep -q '^Linger=yes'; then
  echo "Enabling systemd lingering for $USER ..."
  loginctl enable-linger "$USER" || {
    echo "WARNING: could not enable lingering automatically." >&2
    echo "Run: sudo loginctl enable-linger $USER" >&2
  }
fi

systemctl --user daemon-reload

# Stop our own services first, then the old hand-started "npm run dev" /
# uvicorn processes, so the port cleanup below cannot race the services.
systemctl --user stop "${SERVICES[@]/%/.service}" 2>/dev/null || true
pkill -f "$PROJECT_DIR/frontend_TV/node_modules/.bin/vite" 2>/dev/null || true
pkill -f "$PROJECT_DIR/frontend/node_modules/.bin/vite" 2>/dev/null || true
pkill -f "$PROJECT_DIR/backend/.venv/bin/uvicorn" 2>/dev/null || true

# Wait until the ports are actually released. Otherwise Vite would fall back to
# another port (e.g. 5176) and the reverse proxy/tunnel would return 502.
for port in 5000 5174 5175; do
  for _ in $(seq 1 30); do
    ss -ltn 2>/dev/null | grep -q ":$port " || break
    sleep 0.5
  done
done

systemctl --user enable "${SERVICES[@]/%/.service}"
systemctl --user start "${SERVICES[@]/%/.service}"

echo
systemctl --user --no-pager --lines=0 status "${SERVICES[@]/%/.service}" || true
echo
echo "Done. Check status/logs with:"
echo "  systemctl --user status breathsafe-backend breathsafe-frontend breathsafe-tv"
echo "  journalctl --user -u breathsafe-backend -f"
