#!/usr/bin/env bash
# Remove the BreathSafe per-user systemd services.
#
# Usage:  ./deploy/uninstall.sh
set -euo pipefail

UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
SERVICES=(breathsafe-backend breathsafe-frontend breathsafe-tv)

systemctl --user disable --now "${SERVICES[@]/%/.service}" 2>/dev/null || true
for svc in "${SERVICES[@]}"; do
  rm -f "$UNIT_DIR/$svc.service"
done
systemctl --user daemon-reload

echo "BreathSafe services removed."
