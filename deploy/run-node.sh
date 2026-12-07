#!/usr/bin/env bash
# Helper used by the BreathSafe systemd units.
# Loads nvm (because systemd does not read your ~/.bashrc) and then execs the
# requested command, so the services do not depend on an interactive shell.
set -euo pipefail

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  # shellcheck disable=SC1090
  . "$NVM_DIR/nvm.sh"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "node was not found (looked in PATH and $NVM_DIR)" >&2
  exit 127
fi

exec "$@"
