export const DEFAULT_ESP32_IP = '10.156.166.121';
export const STALE_IPS = ['172.20.10.5', '10.235.91.121'];

/**
 * Clean and format IP address
 */
export function formatIp(ip) {
  if (!ip) return '';
  return String(ip).trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

/**
 * Check if an IP address is considered stale / obsolete
 */
export function isStaleIp(ip) {
  const clean = formatIp(ip);
  if (!clean) return true;
  return STALE_IPS.includes(clean);
}

/**
 * Get saved ESP32 IP from localStorage or fall back to default.
 * Automatically purges known stale IP addresses.
 */
export function getESP32IP() {
  try {
    const saved = localStorage.getItem('esp32_ip');
    const clean = formatIp(saved);
    if (clean && !isStaleIp(clean)) {
      return clean;
    }
  } catch {
    // localStorage might fail in restricted environments
  }
  // If no saved IP or stale IP detected, reset to current ESP32 IP
  try {
    localStorage.setItem('esp32_ip', DEFAULT_ESP32_IP);
  } catch { }
  return DEFAULT_ESP32_IP;
}

/**
 * Save ESP32 IP to localStorage, dispatch update event, and optionally notify backend
 */
export function setESP32IP(ip) {
  if (!ip) return;
  const cleanIp = formatIp(ip);
  if (isStaleIp(cleanIp)) return;

  try {
    localStorage.setItem('esp32_ip', cleanIp);
  } catch { }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('esp32_ip_updated', { detail: cleanIp }));
  }

  // Optional sync with local backend proxy if running
  fetch('/api/set-esp32-ip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ip: cleanIp }),
  }).catch(() => { });
}

/**
 * Base URL for direct ESP32 HTTP communication
 */
export function getESP32BaseUrl(ip) {
  const candidate = formatIp(ip);
  const targetIp = (candidate && !isStaleIp(candidate)) ? candidate : getESP32IP();
  return `http://${targetIp}`;
}

/**
 * Direct ping to ESP32:
 * Requests http://<ESP32_IP>/ping with a 3-second timeout.
 * Verifies that response is ok and { ok: true, status: "connected" }.
 * Returns data object on success, false on failure.
 */
export async function pingESP32(ip, externalSignal) {
  const candidate = formatIp(ip);
  const targetIp = (candidate && !isStaleIp(candidate)) ? candidate : getESP32IP();
  if (!targetIp) return false;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3000);

  // If external signal aborts, abort our internal controller too
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      return false;
    }
    externalSignal.addEventListener('abort', () => {
      clearTimeout(timeoutId);
      controller.abort();
    });
  }

  try {
    const response = await fetch(`http://${targetIp}/ping`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
      headers: { 'Accept': 'application/json' }
    });
    clearTimeout(timeoutId);

    if (response.ok) {
      const data = await response.json();
      if (data && data.ok === true && data.status === 'connected') {
        return data;
      }
      console.warn(`[RoboCam] ESP32 ping responded but verification failed:`, data);
    } else {
      console.warn(`[RoboCam] ESP32 ping returned HTTP ${response.status}`);
    }
    return false;
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name !== 'AbortError') {
      console.error(`[RoboCam] Direct communication to http://${targetIp}/ping failed:`, err);
    }
    return false;
  }
}

/**
 * Discover ESP32: No longer dependent on /api/discover proxy
 */
export async function discoverESP32() {
  return null;
}

/**
 * Direct Start Motion command
 */
export async function sendStartCommand(motionData, ip) {
  const baseUrl = getESP32BaseUrl(ip);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(`${baseUrl}/start`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(motionData || {}),
    });
    clearTimeout(timeoutId);

    if (!response.ok) throw new Error(`ESP32 returned error status: ${response.status}`);
    return await response.json().catch(() => ({ ok: true }));
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

/**
 * Direct Stop Motion command
 */
export async function sendStopCommand(ip) {
  const baseUrl = getESP32BaseUrl(ip);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3000);

  try {
    const response = await fetch(`${baseUrl}/stop`, {
      method: 'POST',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    return response.ok;
  } catch (err) {
    clearTimeout(timeoutId);
    console.error('Stop command failure:', err);
    return false;
  }
}

/**
 * Scan Wi-Fi networks directly from ESP32
 */
export async function scanWifiNetworks(targetIp) {
  const baseUrl = getESP32BaseUrl(targetIp);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(`${baseUrl}/scan`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timeoutId);

    if (!response.ok) throw new Error(`Scan failed with status: ${response.status}`);
    return await response.json();
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

/**
 * Send Wi-Fi credentials directly to ESP32
 */
export async function sendWifiCredentials(ssid, password, targetIp) {
  const baseUrl = getESP32BaseUrl(targetIp);
  const bodyParams = new URLSearchParams();
  bodyParams.append('ssid', ssid);
  bodyParams.append('password', password);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(`${baseUrl}/connect`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: bodyParams.toString(),
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || `Provisioning failed with status: ${response.status}`);
    }
    return await response.json();
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}
