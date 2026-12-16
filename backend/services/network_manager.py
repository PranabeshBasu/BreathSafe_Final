import os
import shutil
import subprocess
import tempfile
import threading
import time
import uuid


class NetworkManagerError(Exception):
    pass


_jobs = {}
_jobs_lock = threading.Lock()


def _run_nmcli(args, timeout=15, error_message=None):
    if shutil.which("nmcli") is None:
        raise NetworkManagerError(
            "NetworkManager's nmcli command is not installed or available."
        )

    env = os.environ.copy()
    env["LANG"] = "C"
    env["LC_ALL"] = "C"

    try:
        result = subprocess.run(
            ["nmcli", *args],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
            env=env,
        )
    except subprocess.TimeoutExpired:
        raise NetworkManagerError("NetworkManager did not respond in time.")
    except OSError:
        raise NetworkManagerError("Could not run NetworkManager's nmcli command.")

    if result.returncode != 0:
        if error_message:
            raise NetworkManagerError(error_message)
        detail = (result.stderr or "").strip()
        raise NetworkManagerError(
            detail[:200] if detail else "NetworkManager could not complete the request."
        )

    return result.stdout or ""


def _split_nmcli_fields(line):
    fields = []
    current = []
    escaped = False

    for char in line:
        if escaped:
            current.append(char)
            escaped = False
        elif char == "\\":
            escaped = True
        elif char == ":":
            fields.append("".join(current))
            current = []
        else:
            current.append(char)

    if escaped:
        current.append("\\")
    fields.append("".join(current))
    return fields


def get_status():
    output = _run_nmcli([
        "--terse", "--escape", "yes",
        "--fields", "DEVICE,TYPE,STATE,CONNECTION",
        "device", "status",
    ])

    devices = []
    for line in output.splitlines():
        fields = _split_nmcli_fields(line)
        if len(fields) < 3 or fields[1].lower() != "wifi":
            continue

        connection = fields[3].strip() if len(fields) > 3 else ""
        devices.append({
            "device": fields[0],
            "state": fields[2].strip(),
            "connection": connection if connection and connection != "--" else None,
        })

    if not devices:
        return {
            "wifi_device": None,
            "state": "unavailable",
            "connected": False,
            "connection": None,
            "ip_address": None,
        }

    devices.sort(
        key=lambda item: item["state"].lower().startswith("connected"),
        reverse=True,
    )
    selected = devices[0]
    connected = selected["state"].lower().startswith("connected")
    ip_address = None

    if connected:
        try:
            addresses = _run_nmcli([
                "--get-values", "IP4.ADDRESS",
                "device", "show", selected["device"],
            ])
            ip_address = next(
                (line.strip() for line in addresses.splitlines() if line.strip()),
                None,
            )
        except NetworkManagerError:
            pass

    return {
        "wifi_device": selected["device"],
        "state": selected["state"],
        "connected": connected,
        "connection": selected["connection"],
        "ip_address": ip_address,
    }


def scan_networks():
    output = _run_nmcli(
        [
            "--terse", "--escape", "yes",
            "--fields", "SSID,SIGNAL,SECURITY",
            "device", "wifi", "list", "--rescan", "yes",
        ],
        timeout=30,
    )

    networks = {}
    for line in output.splitlines():
        fields = _split_nmcli_fields(line)
        if len(fields) < 3:
            continue

        ssid = fields[0].strip()
        if not ssid:
            continue

        try:
            signal = max(0, min(100, int(fields[1])))
        except (TypeError, ValueError):
            signal = 0

        raw_security = fields[2].strip()
        security = (
            "Open"
            if raw_security.lower() in {"", "--", "none", "open"}
            else raw_security
        )
        lowered = security.lower()
        unsupported_reason = None

        if "802.1x" in lowered or "eap" in lowered:
            unsupported_reason = "Enterprise (802.1X/EAP) Wi-Fi is not supported."
        elif "wep" in lowered:
            unsupported_reason = "WEP Wi-Fi is not supported."

        network = {
            "ssid": ssid,
            "signal": signal,
            "security": security,
            "requires_password": security != "Open",
            "supported": unsupported_reason is None,
            "unsupported_reason": unsupported_reason,
        }

        previous = networks.get(ssid)
        if previous is None or signal > previous["signal"]:
            networks[ssid] = network

    return sorted(
        networks.values(),
        key=lambda item: (-item["signal"], item["ssid"].lower()),
    )


def _public_job(job):
    return {
        "job_id": job["job_id"],
        "ssid": job["ssid"],
        "status": job["status"],
        "message": job["message"],
    }


def _update_job(job_id, status, message):
    with _jobs_lock:
        job = _jobs.get(job_id)
        if job is not None:
            job["status"] = status
            job["message"] = message
            job["_updated_at"] = time.time()


def _prune_jobs():
    now = time.time()

    for job_id, job in list(_jobs.items()):
        if (
            job["status"] in {"connected", "failed"}
            and now - job["_updated_at"] > 600
        ):
            del _jobs[job_id]

    finished = sorted(
        (job["_updated_at"], job_id)
        for job_id, job in _jobs.items()
        if job["status"] in {"connected", "failed"}
    )
    while len(_jobs) > 50 and finished:
        _, job_id = finished.pop(0)
        _jobs.pop(job_id, None)


def _connect_worker(job_id, ssid, password):
    _update_job(job_id, "connecting", "Connecting the Raspberry Pi to Wi-Fi.")
    password_file = None

    try:
        status = get_status()
        device = status["wifi_device"]
        if not device:
            raise NetworkManagerError("No Wi-Fi device is available on the Raspberry Pi.")

        args = [
            "--wait", "45",
            "device", "wifi", "connect", ssid,
            "ifname", device,
        ]

        if password is not None:
            with tempfile.NamedTemporaryFile(
                mode="w",
                encoding="utf-8",
                prefix="breathsafe-wifi-",
                delete=False,
            ) as secret_file:
                password_file = secret_file.name
                os.chmod(password_file, 0o600)
                secret_file.write(
                    "802-11-wireless-security.psk:" + password + chr(10)
                )
            args = ["--passwd-file", password_file, *args]

        _run_nmcli(
            args,
            timeout=60,
            error_message=(
                "Connection failed. Check the password, Wi-Fi signal, "
                "and NetworkManager permissions, then try again."
            ),
        )
        _update_job(job_id, "connected", f"Connected to {ssid}.")
    except NetworkManagerError as exc:
        _update_job(job_id, "failed", str(exc))
    except Exception:
        _update_job(
            job_id,
            "failed",
            "The connection could not be completed. Please try again.",
        )
    finally:
        if password_file:
            try:
                os.unlink(password_file)
            except OSError:
                pass


def start_connection(ssid, password=None):
    now = time.time()
    job_id = uuid.uuid4().hex

    with _jobs_lock:
        _prune_jobs()
        _jobs[job_id] = {
            "job_id": job_id,
            "ssid": ssid,
            "status": "queued",
            "message": "Preparing the Wi-Fi connection.",
            "_updated_at": now,
        }

    threading.Thread(
        target=_connect_worker,
        args=(job_id, ssid, password),
        daemon=True,
    ).start()

    with _jobs_lock:
        return _public_job(_jobs[job_id])


def get_connection_job(job_id):
    with _jobs_lock:
        job = _jobs.get(job_id)
        return _public_job(job) if job else None
