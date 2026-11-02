function getApiBase() {
  return '/api/esp32';
}

export function setESP32IP(ip) {
  if (!ip) return;
  const cleanIp = ip.trim();
  localStorage.setItem('esp32_ip', cleanIp);
  fetch('/api/set-esp32-ip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ip: cleanIp }),
  }).catch(() => { });
}

export function getESP32IP() {
  return localStorage.getItem('esp32_ip') || '';
}

// ===== START MOTION =====
export async function sendStartCommand(motionData) {
  const response = await fetch(`${getApiBase()}/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(motionData || {}),
  });
  if (!response.ok) throw new Error(`Server returned exception flag: ${response.status}`);
  return await response.json().catch(() => ({ ok: true }));
}

// ===== STOP MOTION =====
export async function sendStopCommand() {
  try {
    const response = await fetch(`${getApiBase()}/stop`, { method: 'POST' });
    return response.ok;
  } catch (err) {
    console.error('Stop command failure:', err);
    return false;
  }
}

// ===== PING ESP32 =====
export async function pingESP32() {
  try {
    const response = await fetch(`${getApiBase()}/ping`, { cache: 'no-store' });
    if (response.ok) {
      const data = await response.json();
      if (data && (data.ok === true || data.status === 'connected')) {
        return data;
      }
    }
    return false;
  } catch {
    return false;
  }
}

// ===== DISCOVER ESP32 VIA BACKEND PROXY =====
export async function discoverESP32() {
  try {
    const response = await fetch('/api/discover', { cache: 'no-store' });
    if (response.ok) {
      const data = await response.json();
      if (data && data.ok) return data;
    }
    return null;
  } catch {
    return null;
  }
}

// ===== SCAN WIFI NETWORKS =====
export async function scanWifiNetworks(targetIp) {
  const query = targetIp ? `?ip=${encodeURIComponent(targetIp)}` : '';
  const response = await fetch(`/api/wifi-scan${query}`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Scan failed with status: ${response.status}`);
  return await response.json();
}

// ===== SEND WIFI CREDENTIALS TO ESP32 =====
// Firmware expects application/x-www-form-urlencoded on POST /connect
export async function sendWifiCredentials(ssid, password, targetIp) {
  const bodyParams = new URLSearchParams();
  bodyParams.append('ssid', ssid);
  bodyParams.append('password', password);
  if (targetIp) {
    bodyParams.append('esp32_ip', targetIp);
  }

  const response = await fetch('/api/wifi-provision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: bodyParams.toString(),
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || `Provisioning failed with status: ${response.status}`);
  }
  return await response.json();
}
