export const DEFAULT_ESP32_IP = '10.223.162.121';
export const ESP32_IP_STORAGE_KEY = 'esp32_ip';
const ESP32_IP_STORAGE_VERSION_KEY = 'esp32_ip_storage_version';
const ESP32_IP_STORAGE_VERSION = '2';

/**
 * Clean and format IP address
 */
export function formatIp(ip) {
  if (!ip) return '';
  return String(ip).trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

/**
 * Return a normalized IPv4 address, or an empty string when invalid.
 */
export function normalizeESP32IP(ip) {
  const clean = formatIp(ip);
  const octets = clean.split('.');
  if (octets.length !== 4 || octets.some(octet => !/^\d{1,3}$/.test(octet))) return '';
  if (octets.some(octet => Number(octet) > 255)) return '';
  return octets.map(Number).join('.');
}

export function isValidESP32IP(ip) {
  return Boolean(normalizeESP32IP(ip));
}

function initializeIPStorage() {
  try {
    if (localStorage.getItem(ESP32_IP_STORAGE_VERSION_KEY) !== ESP32_IP_STORAGE_VERSION) {
      localStorage.removeItem(ESP32_IP_STORAGE_KEY);
      localStorage.setItem(ESP32_IP_STORAGE_VERSION_KEY, ESP32_IP_STORAGE_VERSION);
    }
  } catch (error) {
    console.warn('[RoboCam] Could not initialize saved ESP32 IP settings:', error);
  }
}

/**
 * Get saved ESP32 IP from localStorage or fall back to default.
 */
export function getESP32IP() {
  initializeIPStorage();
  try {
    const saved = normalizeESP32IP(localStorage.getItem(ESP32_IP_STORAGE_KEY));
    return saved || DEFAULT_ESP32_IP;
  } catch (error) {
    console.warn('[RoboCam] Could not read saved ESP32 IP settings:', error);
    return DEFAULT_ESP32_IP;
  }
}

/**
 * Save ESP32 IP to localStorage and notify other app components.
 */
export function setESP32IP(ip) {
  const cleanIp = normalizeESP32IP(ip);
  if (!cleanIp) throw new Error('Enter a valid IPv4 address.');
  initializeIPStorage();
  localStorage.setItem(ESP32_IP_STORAGE_KEY, cleanIp);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('esp32_ip_updated', { detail: cleanIp }));
  }

  fetch('/api/set-esp32-ip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ip: cleanIp }),
  }).catch(error => {
    console.warn('[RoboCam] Optional local IP sync is unavailable:', error);
  });
}

/**
 * Base URL for direct ESP32 HTTP communication
 */
export function getESP32BaseUrl(ip) {
  const targetIp = ip ? normalizeESP32IP(ip) : getESP32IP();
  if (!targetIp) throw new Error('Enter a valid ESP32 IPv4 address.');
  return `http://${targetIp}`;
}

/**
 * Make a direct browser request to an ESP32 endpoint.
 */
export function fetchESP32(path, options = {}, ip) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
    throw new Error('ESP32 endpoint must be a path beginning with one slash.');
  }
  return fetch(`${getESP32BaseUrl(ip)}${path}`, options);
}

export class ESP32ConnectionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ESP32ConnectionError';
    this.code = code;
  }
}

/**
 * Direct ping to ESP32:
 * Requests http://<ESP32_IP>/ping with a 3-second timeout.
 * Verifies that response is ok and { ok: true, status: "connected" }.
 * Returns the response data on success and throws a descriptive error on failure.
 *
 * @param {string} [ip] - Target IP address (defaults to stored/default IP)
 * @param {AbortSignal|{ signal?: AbortSignal, silent?: boolean }} [options] - External signal and options
 */
export async function pingESP32(ip, options) {
  const targetIp = ip ? normalizeESP32IP(ip) : getESP32IP();
  if (!targetIp) throw new Error('Enter a valid ESP32 IPv4 address.');
  const isSignal = typeof AbortSignal !== 'undefined' && options instanceof AbortSignal;
  const externalSignal = isSignal ? options : options?.signal;
  const silent = typeof options === 'object' && options !== null && 'silent' in options
    ? Boolean(options.silent)
    : false;

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 3000);

  let onExternalAbort = null;
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      throw new DOMException('The connection check was cancelled.', 'AbortError');
    }
    onExternalAbort = () => {
      controller.abort();
    };
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const response = await fetchESP32('/ping', {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
      headers: { 'Accept': 'application/json' }
    }, targetIp);
    if (!response.ok) {
      throw new ESP32ConnectionError('http', `ESP32 returned HTTP ${response.status} for /ping.`);
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new ESP32ConnectionError('invalid-response', 'ESP32 /ping did not return valid JSON.');
    }
    if (!data || data.ok !== true || data.status !== 'connected') {
      throw new ESP32ConnectionError('invalid-response', 'ESP32 /ping response did not confirm a connection.');
    }
    return data;
  } catch (err) {
    let error = err;
    if (timedOut) {
      error = new ESP32ConnectionError('timeout', `Connection to ${targetIp} timed out after 3 seconds.`);
    } else if (!(err instanceof ESP32ConnectionError) && err.name !== 'AbortError') {
      error = new ESP32ConnectionError('network', `Could not reach http://${targetIp}/ping.`);
    }
    if (!silent && error.name !== 'AbortError') {
      console.warn('[RoboCam] ESP32 connection check failed:', error);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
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
 * Initiates movement from Start to End position using the selected speed.
 * The ESP32 executes step-by-step movement and delays (e.g., 1500ms at speed 10, 150ms at speed 100).
 */
export async function sendStartCommand(motionData, ip, speed) {
  const baseUrl = getESP32BaseUrl(ip);
  const controller = new AbortController();
  // Allow sufficient time for the motor to physically complete all steps at slow speeds (e.g. 1500ms/step)
  const timeoutId = setTimeout(() => controller.abort(), 180000); // 3 minutes timeout

  const selectedSpeed = speed !== undefined
    ? Number(speed)
    : (motionData?.speed !== undefined
      ? Number(motionData.speed)
      : (motionData?.value !== undefined
        ? Number(motionData.value)
        : (motionData?.angle !== undefined
          ? Number(motionData.angle)
          : (motionData?.packetAngle !== undefined ? Number(motionData.packetAngle) : undefined))));

  const queryParams = new URLSearchParams();
  if (selectedSpeed !== undefined && !isNaN(selectedSpeed)) {
    queryParams.set('speed', selectedSpeed);
    queryParams.set('value', selectedSpeed);
    queryParams.set('angle', selectedSpeed);
  }
  const queryString = queryParams.toString() ? `?${queryParams.toString()}` : '';
  const url = `${baseUrl}/start${queryString}`;

  console.log(`[START API] Selected speed: ${selectedSpeed}, Sending /start request to ${url}`);

  try {
    // Proactively synchronize /setspeed on the ESP32 and await confirmation before /start executes
    if (selectedSpeed !== undefined && !isNaN(selectedSpeed)) {
      try {
        await fetchESP32(`/setspeed?value=${selectedSpeed}&speed=${selectedSpeed}`, {
          method: 'GET',
          cache: 'no-store',
          headers: { 'Accept': 'application/json' }
        }, ip);
      } catch (e) {
        console.warn('[START API] /setspeed sync warning:', e);
      }
    }

    const payload = {
      ...(motionData || {}),
      ...(selectedSpeed !== undefined ? { speed: selectedSpeed, value: selectedSpeed, angle: selectedSpeed } : {})
    };

    const response = await fetchESP32(`/start${queryString}`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, ip);
    clearTimeout(timeoutId);

    if (!response.ok) throw new Error(`ESP32 returned error status: ${response.status}`);
    return await response.json().catch(() => ({ ok: true }));
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

/**
 * Direct Reset Motion command
 * Moves the motor back to Start position.
 * The ESP32 firmware handles the restart at speed 100 with 150 ms step delay.
 * Does NOT alter the frontend speed slider state.
 */
export async function sendResetCommand(ip) {
  const controller = new AbortController();
  // Allow sufficient time for the motor to physically return to Start position
  const timeoutId = setTimeout(() => controller.abort(), 120000); // 2 minutes timeout

  try {
    const response = await fetchESP32('/reset?speed=100&value=100&angle=100', {
      method: 'POST',
      signal: controller.signal,
      cache: 'no-store',
      headers: { 'Accept': 'application/json' }
    }, ip);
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
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3000);

  try {
    const response = await fetchESP32('/stop', {
      method: 'POST',
      signal: controller.signal,
    }, ip);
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
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetchESP32('/scan', {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    }, targetIp);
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
  const bodyParams = new URLSearchParams();
  bodyParams.append('ssid', ssid);
  bodyParams.append('password', password);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetchESP32('/connect', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: bodyParams.toString(),
    }, targetIp);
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
