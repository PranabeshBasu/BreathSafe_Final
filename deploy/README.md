# BreathSafe services (systemd, per user)

The three apps run as **per-user systemd services**:

| Service | Command | Port |
|---|---|---|
| `breathsafe-backend` | `backend/.venv/bin/uvicorn main:app --host 127.0.0.1 --port 5000 --reload` | 5000 |
| `breathsafe-frontend` | `npm run dev` in `frontend/` (Vite) | 5175 |
| `breathsafe-tv` | `npm run dev` in `frontend_TV/` (Vite) | 5174 |

Each unit has `Restart=always` and `StartLimitIntervalSec=0`, so the apps are
restarted forever if they crash. Per-user **lingering** keeps them alive after
you close SSH and starts them automatically at boot.

## Install / update

```bash
./deploy/install.sh
```

The script installs the units into `~/.config/systemd/user/`, enables lingering,
stops any hand-started `vite`/`uvicorn` processes on those ports, then enables
and starts all three services.

## Day-to-day commands

```bash
# status of all three
systemctl --user status breathsafe-backend breathsafe-frontend breathsafe-tv

# restart one (e.g. after editing backend code)
systemctl --user restart breathsafe-backend

# stop / start
systemctl --user stop breathsafe-frontend
systemctl --user start breathsafe-frontend

# live logs
journalctl --user -u breathsafe-backend -f
journalctl --user -u breathsafe-frontend -f
journalctl --user -u breathsafe-tv -f

# make sure it survives logout / starts on boot
loginctl show-user "$USER" | grep Linger   # must say Linger=yes
```

## Uninstall

```bash
./deploy/uninstall.sh
```

## Notes

- If you move the project, re-run `./deploy/install.sh` so the units get the
  new path.
- Node is loaded from nvm by `run-node.sh`, so changing the nvm default does not
  break the services.
- `enable-linger` may need `sudo` on some systems:
  `sudo loginctl enable-linger "$USER"`.
