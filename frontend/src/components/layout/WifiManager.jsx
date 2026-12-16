import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Signal,
  Wifi,
  X,
} from "lucide-react";
import {
  connectWifi,
  fetchHealth,
  fetchWifiConnectionJob,
  fetchWifiStatus,
  scanWifiNetworks,
} from "../../api/client";

const TOKEN_KEY = "breathsafe_wifi_manager_token";
const wait = (milliseconds) =>
  new Promise((resolve) => window.setTimeout(resolve, milliseconds));

function errorMessage(error) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}

export default function WifiManager() {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState(null);
  const [health, setHealth] = useState(null);
  const [networks, setNetworks] = useState([]);
  const [selectedSsid, setSelectedSsid] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [job, setJob] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const selectedNetwork = networks.find(
    (network) => network.ssid === selectedSsid,
  );

  useEffect(() => {
    if (!open) return undefined;

    let savedToken = "";
    try {
      savedToken = window.sessionStorage.getItem(TOKEN_KEY) || "";
    } catch {
      // The token can still be entered manually if storage is unavailable.
    }

    if (!savedToken) return undefined;

    let cancelled = false;
    setToken(savedToken);
    setChecking(true);
    setError("");

    fetchWifiStatus(savedToken)
      .then(async (nextStatus) => {
        if (cancelled) return;
        setStatus(nextStatus);
        setAuthorized(true);
        const nextHealth = await fetchHealth().catch(() => null);
        if (!cancelled) setHealth(nextHealth);
      })
      .catch((requestError) => {
        if (cancelled) return;
        try {
          window.sessionStorage.removeItem(TOKEN_KEY);
        } catch {
          // Ignore unavailable browser storage.
        }
        setAuthorized(false);
        setError(errorMessage(requestError));
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  async function verifyToken(event) {
    event.preventDefault();
    const value = token.trim();

    if (!value) {
      setError("Enter the Wi-Fi Manager access token configured on the Pi.");
      return;
    }

    setChecking(true);
    setError("");
    setMessage("");

    try {
      const nextStatus = await fetchWifiStatus(value);
      setToken(value);
      setStatus(nextStatus);
      setAuthorized(true);

      try {
        window.sessionStorage.setItem(TOKEN_KEY, value);
      } catch {
        // Keep the token in component state if storage is unavailable.
      }

      const nextHealth = await fetchHealth().catch(() => null);
      setHealth(nextHealth);
      setMessage("Access verified. Scan for nearby Wi-Fi networks.");
    } catch (requestError) {
      setAuthorized(false);
      try {
        window.sessionStorage.removeItem(TOKEN_KEY);
      } catch {
        // Ignore unavailable browser storage.
      }
      setError(errorMessage(requestError));
    } finally {
      setChecking(false);
    }
  }

  async function refreshStatus() {
    setChecking(true);
    setError("");
    try {
      const nextStatus = await fetchWifiStatus(token);
      setStatus(nextStatus);
      const nextHealth = await fetchHealth().catch(() => null);
      setHealth(nextHealth);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setChecking(false);
    }
  }

  async function scanNetworks() {
    setScanning(true);
    setError("");
    setMessage("");
    try {
      const result = await scanWifiNetworks(token);
      const found = Array.isArray(result.networks) ? result.networks : [];
      setNetworks(found);
      setSelectedSsid((previous) =>
        found.some((network) => network.ssid === previous)
          ? previous
          : found[0]?.ssid || "",
      );
      setPassword("");
      setMessage(
        found.length
          ? `Found ${found.length} network${found.length === 1 ? "" : "s"}.`
          : "No Wi-Fi networks were found. Try scanning closer to the router.",
      );
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setScanning(false);
    }
  }

  async function connectToSelectedNetwork(event) {
    event.preventDefault();

    if (!selectedNetwork) {
      setError("Select a Wi-Fi network first.");
      return;
    }
    if (!selectedNetwork.supported) {
      setError(
        selectedNetwork.unsupported_reason ||
          "This Wi-Fi security type is not supported.",
      );
      return;
    }
    if (selectedNetwork.requires_password && !password) {
      setError("Enter the Wi-Fi password.");
      return;
    }

    setConnecting(true);
    setError("");
    setMessage("");
    setJob(null);

    let requestAccepted = false;

    try {
      const started = await connectWifi(
        token,
        selectedNetwork.ssid,
        selectedNetwork.requires_password ? password : null,
      );
      requestAccepted = true;
      setPassword("");
      setJob(started);

      let currentJob = started;
      for (
        let attempt = 0;
        attempt < 50 &&
        currentJob.status !== "connected" &&
        currentJob.status !== "failed";
        attempt += 1
      ) {
        await wait(1200);
        currentJob = await fetchWifiConnectionJob(token, started.job_id);
        setJob(currentJob);
      }

      if (currentJob.status === "connected") {
        setStatus((previous) =>
          previous
            ? {
                ...previous,
                connected: true,
                state: "connected",
                connection: selectedNetwork.ssid,
              }
            : previous,
        );
        setMessage(
          `Connected to ${selectedNetwork.ssid}. The Pi's address may change; reconnect to the same Wi-Fi if this page stops responding.`,
        );
      } else if (currentJob.status === "failed") {
        setError(currentJob.message || "The Wi-Fi connection failed.");
      } else {
        setMessage(
          "The connection is taking longer than expected. Check the Pi's Wi-Fi status and try again if needed.",
        );
      }
    } catch (requestError) {
      if (requestAccepted) {
        setMessage(
          "The Pi became unreachable while connecting. It may have switched Wi-Fi. Reconnect this device to the Pi's new network, then open the dashboard using the Pi's current address.",
        );
      } else {
        setError(errorMessage(requestError));
      }
    } finally {
      setConnecting(false);
    }
  }

  function forgetToken() {
    try {
      window.sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // Ignore unavailable browser storage.
    }
    setToken("");
    setAuthorized(false);
    setStatus(null);
    setHealth(null);
    setNetworks([]);
    setSelectedSsid("");
    setPassword("");
    setJob(null);
    setError("");
    setMessage("");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="nav-link flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm tracking-wider transition"
        aria-label="Open Wi-Fi Manager"
      >
        <Wifi size={16} />
        <span className="hidden sm:inline">WI-FI</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-5"
          onMouseDown={() => setOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="wifi-manager-title"
            className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 text-slate-100 shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-white/10 bg-slate-950/95 px-5 py-4 backdrop-blur">
              <div className="flex items-center gap-3">
                <span className="rounded-xl bg-cyan-400/10 p-2.5 text-cyan-300">
                  <Wifi size={22} />
                </span>
                <div>
                  <h2
                    id="wifi-manager-title"
                    className="font-semibold tracking-wide"
                  >
                    Raspberry Pi Wi-Fi
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Connect the Pi to a nearby network.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
                aria-label="Close Wi-Fi Manager"
              >
                <X size={19} />
              </button>
            </header>

            <div className="space-y-4 p-5">
              {!authorized ? (
                <form onSubmit={verifyToken} className="space-y-4">
                  <p className="text-sm leading-6 text-slate-300">
                    Enter the Wi-Fi Manager access token configured in the
                    Raspberry Pi&apos;s{" "}
                    <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-xs">
                      .env
                    </span>{" "}
                    file.
                  </p>

                  <label
                    htmlFor="wifi-manager-token"
                    className="block text-sm text-slate-300"
                  >
                    Access token
                  </label>
                  <div className="relative">
                    <KeyRound
                      size={17}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                    />
                    <input
                      id="wifi-manager-token"
                      type={showToken ? "text" : "password"}
                      autoComplete="off"
                      value={token}
                      onChange={(event) => setToken(event.target.value)}
                      placeholder="Paste the Pi's Wi-Fi Manager token"
                      className="w-full rounded-xl border border-white/10 bg-white/5 py-3 pl-10 pr-12 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-400/60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((visible) => !visible)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-slate-400 hover:text-white"
                      aria-label={
                        showToken ? "Hide access token" : "Show access token"
                      }
                    >
                      {showToken ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={checking}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-wait disabled:opacity-60"
                  >
                    {checking && (
                      <Loader2 size={17} className="animate-spin" />
                    )}
                    {checking ? "Checking access…" : "Unlock Wi-Fi Manager"}
                  </button>
                  <p className="text-xs leading-5 text-slate-500">
                    The token is kept in this browser tab&apos;s session only.
                    It is not saved in the project.
                  </p>
                </form>
              ) : (
                <>
                  <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs uppercase tracking-widest text-slate-400">
                          Raspberry Pi Wi-Fi
                        </p>
                        <p className="mt-1 font-medium">
                          {status?.connected
                            ? `Connected to ${status.connection || "Wi-Fi"}`
                            : status?.state === "unavailable"
                              ? "No Wi-Fi device found"
                              : status?.state || "Status unknown"}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {status?.wifi_device
                            ? `Device: ${status.wifi_device}`
                            : "Check that NetworkManager and a Wi-Fi adapter are available."}
                          {status?.ip_address
                            ? ` · IP: ${status.ip_address}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {checking ? (
                          <Loader2
                            size={17}
                            className="animate-spin text-cyan-300"
                          />
                        ) : (
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${
                              status?.connected
                                ? "bg-emerald-400"
                                : "bg-amber-400"
                            }`}
                          />
                        )}
                        <span className="text-xs text-slate-300">
                          {status?.connected
                            ? "Connected to Wi-Fi"
                            : "Not connected"}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
                      <p className="text-xs text-slate-400">
                        Firebase:{" "}
                        <span
                          className={
                            health?.firebase === "ok"
                              ? "font-medium text-emerald-300"
                              : "font-medium text-amber-300"
                          }
                        >
                          {health?.firebase === "ok"
                            ? "reachable"
                            : health?.firebase === "error"
                              ? "not reachable"
                              : "status unavailable"}
                        </span>
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={refreshStatus}
                          disabled={checking || connecting}
                          className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 transition hover:bg-white/10 disabled:opacity-50"
                        >
                          <RefreshCw size={13} />
                          Refresh
                        </button>
                        <button
                          type="button"
                          onClick={forgetToken}
                          className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-400 transition hover:bg-white/10 hover:text-white"
                        >
                          Lock
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">
                        Available networks
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        Select a network, then enter its password if required.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={scanNetworks}
                      disabled={scanning || connecting}
                      className="flex shrink-0 items-center gap-2 rounded-xl border border-cyan-300/20 bg-cyan-300/10 px-3 py-2 text-xs font-medium text-cyan-200 transition hover:bg-cyan-300/20 disabled:cursor-wait disabled:opacity-50"
                    >
                      {scanning ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <RefreshCw size={15} />
                      )}
                      {scanning ? "Scanning…" : "Scan"}
                    </button>
                  </div>

                  <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                    {networks.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-sm text-slate-500">
                        {scanning
                          ? "Looking for nearby Wi-Fi networks…"
                          : "Scan to list nearby Wi-Fi networks."}
                      </div>
                    ) : (
                      networks.map((network) => {
                        const selected = network.ssid === selectedSsid;
                        return (
                          <button
                            key={network.ssid}
                            type="button"
                            onClick={() => {
                              setSelectedSsid(network.ssid);
                              setPassword("");
                              setError("");
                            }}
                            disabled={!network.supported || connecting}
                            aria-pressed={selected}
                            className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                              selected
                                ? "border-cyan-300/50 bg-cyan-300/10"
                                : "border-white/10 bg-white/[0.03] hover:bg-white/[0.07]"
                            }`}
                          >
                            <span className="text-cyan-200">
                              {network.requires_password ? (
                                <Lock size={17} />
                              ) : (
                                <Wifi size={17} />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-slate-100">
                                {network.ssid}
                              </span>
                              <span className="mt-1 block text-xs text-slate-500">
                                {network.security}
                                {network.supported
                                  ? ""
                                  : ` · ${network.unsupported_reason}`}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5 text-xs text-slate-400">
                              <Signal size={15} />
                              {network.signal}%
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {selectedNetwork && (
                    <form
                      onSubmit={connectToSelectedNetwork}
                      className="space-y-3"
                    >
                      {selectedNetwork.requires_password && (
                        <div>
                          <label
                            htmlFor="wifi-network-password"
                            className="mb-1.5 block text-sm text-slate-300"
                          >
                            Password for {selectedNetwork.ssid}
                          </label>
                          <div className="relative">
                            <input
                              id="wifi-network-password"
                              type={showPassword ? "text" : "password"}
                              autoComplete="new-password"
                              value={password}
                              onChange={(event) =>
                                setPassword(event.target.value)
                              }
                              placeholder="Enter Wi-Fi password"
                              disabled={
                                connecting || !selectedNetwork.supported
                              }
                              className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-3 pr-12 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-400/60 disabled:opacity-50"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setShowPassword((visible) => !visible)
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-slate-400 hover:text-white"
                              aria-label={
                                showPassword
                                  ? "Hide Wi-Fi password"
                                  : "Show Wi-Fi password"
                              }
                            >
                              {showPassword ? (
                                <EyeOff size={17} />
                              ) : (
                                <Eye size={17} />
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={
                          connecting ||
                          scanning ||
                          !selectedNetwork.supported ||
                          (selectedNetwork.requires_password && !password)
                        }
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {connecting && (
                          <Loader2 size={17} className="animate-spin" />
                        )}
                        {connecting
                          ? "Connecting Raspberry Pi…"
                          : `Connect to ${selectedNetwork.ssid}`}
                      </button>

                      <p className="text-xs leading-5 text-slate-500">
                        The page may disconnect while the Pi changes networks.
                        Reconnect your phone or computer to the same Wi-Fi and
                        reopen the dashboard using the Pi&apos;s current address.
                      </p>
                    </form>
                  )}

                  {job && (
                    <div
                      className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm ${
                        job.status === "connected"
                          ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-200"
                          : job.status === "failed"
                            ? "border-red-400/20 bg-red-400/10 text-red-200"
                            : "border-cyan-300/20 bg-cyan-300/10 text-cyan-100"
                      }`}
                    >
                      {job.status === "connected" ? (
                        <CheckCircle2
                          size={17}
                          className="mt-0.5 shrink-0"
                        />
                      ) : job.status === "failed" ? (
                        <AlertCircle size={17} className="mt-0.5 shrink-0" />
                      ) : (
                        <Loader2
                          size={17}
                          className="mt-0.5 shrink-0 animate-spin"
                        />
                      )}
                      <span>{job.message}</span>
                    </div>
                  )}
                </>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2.5 text-sm text-red-200">
                  <AlertCircle size={17} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {message && (
                <p className="rounded-xl border border-cyan-300/15 bg-cyan-300/[0.06] px-3 py-2.5 text-sm leading-5 text-cyan-100">
                  {message}
                </p>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
