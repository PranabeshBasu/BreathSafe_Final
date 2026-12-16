import secrets
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from config import WIFI_MANAGER_TOKEN
from services import network_manager
from services.network_manager import NetworkManagerError


def require_wifi_token(authorization: Optional[str] = Header(default=None)):
    if not WIFI_MANAGER_TOKEN:
        raise HTTPException(
            status_code=503,
            detail="The Wi-Fi Manager token has not been configured on the Raspberry Pi.",
        )

    parts = authorization.split(None, 1) if authorization else []
    if (
        len(parts) != 2
        or parts[0].lower() != "bearer"
        or not secrets.compare_digest(
            parts[1].strip().encode("utf-8"),
            WIFI_MANAGER_TOKEN.encode("utf-8"),
        )
    ):
        raise HTTPException(
            status_code=401,
            detail="A valid Wi-Fi Manager token is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )


router = APIRouter(
    prefix="/network",
    tags=["network"],
    dependencies=[Depends(require_wifi_token)],
)


class ConnectRequest(BaseModel):
    ssid: str = Field(..., min_length=1, max_length=32)
    password: Optional[str] = None


@router.get("/status")
def wifi_status():
    try:
        return network_manager.get_status()
    except NetworkManagerError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/scan")
def wifi_scan():
    try:
        return {"networks": network_manager.scan_networks()}
    except NetworkManagerError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/connect")
def wifi_connect(request: ConnectRequest):
    ssid = request.ssid

    try:
        ssid_bytes = ssid.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise HTTPException(status_code=400, detail="Invalid Wi-Fi network name.") from exc

    if (
        not ssid.strip()
        or len(ssid_bytes) > 32
        or any(ord(char) < 32 or ord(char) == 127 for char in ssid)
    ):
        raise HTTPException(status_code=400, detail="Invalid Wi-Fi network name.")

    password = request.password
    if password is not None:
        if len(password) > 64 or any(char in password for char in "\r\n\x00"):
            raise HTTPException(status_code=400, detail="Invalid Wi-Fi password.")
        if password == "":
            password = None

    return network_manager.start_connection(ssid, password)


@router.get("/connect/{job_id}")
def wifi_connection_job(job_id: str):
    job = network_manager.get_connection_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Wi-Fi connection job not found.")
    return job
