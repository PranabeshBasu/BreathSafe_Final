async function get(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} → ${res.status}`);
  return res.json();
}

async function wifiRequest(path, token, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    // Use the HTTP status below if the response has no JSON body.
  }

  if (!res.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : null;
    throw new Error(detail || `${path} → ${res.status}`);
  }

  return data;
}

export const fetchLive = () => get("/api/live");
export const fetchHistory = (minutes = 30) => get(`/api/history?minutes=${minutes}`);
export const fetchHealth = () => get("/api/health");
export const fetchAnalytics = (range) => {
  const q =
    range.preset === "custom"
      ? `start=${encodeURIComponent(range.start)}&end=${encodeURIComponent(range.end)}`
      : `range=${range.preset}`;
  return get(`/api/analytics?${q}`);
};
export const fetchHeatmap = () => get("/api/analytics/heatmap");

export const fetchWifiStatus = (token) =>
  wifiRequest("/api/network/status", token);

export const scanWifiNetworks = (token) =>
  wifiRequest("/api/network/scan", token, { method: "POST" });

export const connectWifi = (token, ssid, password) =>
  wifiRequest("/api/network/connect", token, {
    method: "POST",
    body: JSON.stringify({ ssid, password: password || null }),
  });

export const fetchWifiConnectionJob = (token, jobId) =>
  wifiRequest(`/api/network/connect/${encodeURIComponent(jobId)}`, token);
