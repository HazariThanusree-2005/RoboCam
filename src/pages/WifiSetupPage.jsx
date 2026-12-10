import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  DEFAULT_ESP32_IP,
  normalizeESP32IP,
  pingESP32,
  scanWifiNetworks,
  sendWifiCredentials,
} from '../utils/esp32';

const ESP32_SETUP_AP_IP = '192.168.4.1';
const CONNECTION_CHECK_ATTEMPTS = 24;
const CONNECTION_CHECK_INTERVAL_MS = 2500;
const MANUAL_NETWORK = '__manual_network__';

const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

export default function WifiSetupPage() {
  const { esp32IP, updateESP32IP, setEspConnected } = useApp();
  const [networks, setNetworks] = useState([]);
  const [scanState, setScanState] = useState('idle');
  const [selectedNetwork, setSelectedNetwork] = useState('');
  const [manualSSID, setManualSSID] = useState('');
  const [password, setPassword] = useState('');
  const [ipDraft, setIpDraft] = useState(esp32IP);
  const [connectionState, setConnectionState] = useState('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const activeCheckRef = useRef(null);

  useEffect(() => () => {
    if (activeCheckRef.current) activeCheckRef.current.abort();
  }, []);

  const handleScan = async () => {
    setScanState('loading');
    setErrorMessage('');
    try {
      const result = await scanWifiNetworks(ESP32_SETUP_AP_IP);
      if (!result || typeof result !== 'object' || Array.isArray(result)) {
        throw new Error('The ESP32 returned an unexpected network list.');
      }
      const foundNetworks = Object.keys(result).filter(ssid => ssid.trim());
      setNetworks(foundNetworks);
      setSelectedNetwork(current => foundNetworks.includes(current) ? current : '');
      setScanState('loaded');
      if (foundNetworks.length === 0) {
        setErrorMessage('No Wi-Fi networks were found. Try scanning again or enter a hidden network name.');
      }
    } catch (error) {
      setNetworks([]);
      setScanState('failed');
      setErrorMessage(`Could not scan networks from the ESP32 at ${ESP32_SETUP_AP_IP}. ${error.message} Join the RoboCam_Setup Wi-Fi and allow local-network access if your browser requests it.`);
    }
  };

  const verifyStationConnection = async (targetIp, attempts, initialMessage) => {
    const cleanTargetIp = normalizeESP32IP(targetIp);
    if (!cleanTargetIp) {
      setConnectionState('failed');
      setErrorMessage('Enter a valid ESP32 IPv4 address before checking the connection.');
      return false;
    }

    if (activeCheckRef.current) activeCheckRef.current.abort();
    const controller = new AbortController();
    activeCheckRef.current = controller;
    setConnectionState('connecting');
    setErrorMessage('');
    setStatusMessage(initialMessage);
    let lastError = null;

    try {
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        if (controller.signal.aborted) return false;
        setStatusMessage(`${initialMessage} Checking ${cleanTargetIp} (${attempt + 1}/${attempts})…`);
        try {
          const response = await pingESP32(cleanTargetIp, {
            signal: controller.signal,
            silent: true,
          });
          const returnedIp = normalizeESP32IP(response.ip);
          if (!returnedIp) {
            setConnectionState('failed');
            setErrorMessage('The ESP32 responded to /ping, but did not include a valid IP address.');
            return false;
          }

          try {
            updateESP32IP(returnedIp);
          } catch (error) {
            setConnectionState('failed');
            setErrorMessage(`ESP32 responded at ${returnedIp}, but its IP could not be saved: ${error.message}`);
            return false;
          }

          setEspConnected(true);
          setConnectionState('connected');
          setStatusMessage(`RoboCam connected at ${returnedIp}.`);
          return true;
        } catch (error) {
          if (error.name === 'AbortError') return false;
          lastError = error;
        }

        if (attempt < attempts - 1) {
          await wait(CONNECTION_CHECK_INTERVAL_MS);
        }
      }
    } finally {
      if (activeCheckRef.current === controller) activeCheckRef.current = null;
    }

    setConnectionState('failed');
    setErrorMessage(
      `Could not verify the ESP32 at ${cleanTargetIp}. Switch this device to the home Wi-Fi, confirm the router reservation, then retry. ${lastError?.message || ''}`
    );
    return false;
  };

  const handleConnect = async event => {
    event.preventDefault();
    const ssid = selectedNetwork === MANUAL_NETWORK ? manualSSID.trim() : selectedNetwork;
    if (!ssid) {
      setErrorMessage('Select a Wi-Fi network or enter its name.');
      return;
    }

    setConnectionState('connecting');
    setErrorMessage('');
    setStatusMessage(`Sending Wi-Fi credentials for "${ssid}" to RoboCam…`);
    try {
      const result = await sendWifiCredentials(ssid, password, ESP32_SETUP_AP_IP);
      if (!result || result.ok !== true) {
        throw new Error(result?.error || 'The ESP32 did not confirm that it saved the credentials.');
      }

      const targetIp = normalizeESP32IP(ipDraft) || normalizeESP32IP(esp32IP) || DEFAULT_ESP32_IP;
      await verifyStationConnection(
        targetIp,
        CONNECTION_CHECK_ATTEMPTS,
        'Credentials saved. The ESP32 is restarting. Switch this device from RoboCam_Setup to your home Wi-Fi; this page cannot switch networks.'
      );
    } catch (error) {
      setConnectionState('failed');
      setErrorMessage(`Could not submit Wi-Fi settings to the ESP32. ${error.message}`);
    }
  };

  const handleSaveIp = event => {
    event.preventDefault();
    const cleanIp = normalizeESP32IP(ipDraft);
    if (!cleanIp) {
      setErrorMessage('Enter a valid IPv4 address.');
      return;
    }
    try {
      updateESP32IP(cleanIp);
      setIpDraft(cleanIp);
      setErrorMessage('');
      setStatusMessage(`ESP32 IP saved: ${cleanIp}.`);
    } catch (error) {
      setErrorMessage(`Could not save the ESP32 IP: ${error.message}`);
    }
  };

  const selectedSSID = selectedNetwork === MANUAL_NETWORK ? manualSSID.trim() : selectedNetwork;
  const isConnecting = connectionState === 'connecting';

  return (
    <main className="min-h-screen bg-transparent px-5 py-10 text-white">
      <section className="mx-auto max-w-md rounded-3xl border border-white/10 bg-black/50 p-6 shadow-2xl backdrop-blur-xl">
        <h1 className="robocam-title-audiowide text-2xl">Connect RoboCam</h1>
        <p className="mt-3 text-sm leading-relaxed text-white/65">
          Join the ESP32&apos;s <strong>RoboCam_Setup</strong> Wi-Fi from your device, then scan for networks. RoboCam scans using the ESP32 at {ESP32_SETUP_AP_IP}; it cannot scan or switch your phone&apos;s Wi-Fi itself.
        </p>

        <div className="mt-5">
          <button
            type="button"
            onClick={handleScan}
            disabled={scanState === 'loading' || isConnecting}
            className="w-full rounded-xl border border-blue-400/30 bg-blue-500/15 px-4 py-3 text-sm font-semibold text-blue-100 hover:bg-blue-500/25 disabled:opacity-50"
          >
            {scanState === 'loading' ? 'Scanning…' : 'Scan Networks'}
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-white/45">
          Current firmware returns SSID names only. Signal strength and security information are not included in its scan response.
        </p>

        <form onSubmit={handleConnect} className="mt-5 space-y-4">
          <div>
            <label htmlFor="wifi-network" className="mb-2 block text-xs font-semibold uppercase tracking-wide text-white/60">
              Wi-Fi network
            </label>
            <select
              id="wifi-network"
              value={selectedNetwork}
              onChange={event => setSelectedNetwork(event.target.value)}
              disabled={isConnecting}
              className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm text-white outline-none focus:border-blue-400/60"
            >
              <option value="" className="bg-neutral-900">Select a scanned network</option>
              {networks.map(ssid => (
                <option key={ssid} value={ssid} className="bg-neutral-900">
                  {ssid} — signal/security not provided
                </option>
              ))}
              <option value={MANUAL_NETWORK} className="bg-neutral-900">Enter hidden network name</option>
            </select>
          </div>

          {selectedNetwork === MANUAL_NETWORK && (
            <div>
              <label htmlFor="wifi-ssid" className="mb-2 block text-xs font-semibold uppercase tracking-wide text-white/60">
                Network name (SSID)
              </label>
              <input
                id="wifi-ssid"
                type="text"
                autoComplete="off"
                value={manualSSID}
                onChange={event => setManualSSID(event.target.value)}
                disabled={isConnecting}
                className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm text-white outline-none focus:border-blue-400/60"
              />
            </div>
          )}

          <div>
            <label htmlFor="wifi-password" className="mb-2 block text-xs font-semibold uppercase tracking-wide text-white/60">
              Wi-Fi password
            </label>
            <input
              id="wifi-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              disabled={isConnecting}
              placeholder="Leave blank for an open network"
              className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm text-white outline-none focus:border-blue-400/60"
            />
          </div>

          <button
            type="submit"
            disabled={isConnecting || !selectedSSID}
            className="w-full rounded-xl border border-green-400/30 bg-green-500/15 px-4 py-3 text-sm font-semibold text-green-100 hover:bg-green-500/25 disabled:opacity-50"
          >
            {isConnecting ? 'Connecting…' : 'Connect'}
          </button>
        </form>

        {connectionState === 'failed' && (
          <button
            type="button"
            onClick={() => verifyStationConnection(
              normalizeESP32IP(ipDraft) || normalizeESP32IP(esp32IP) || DEFAULT_ESP32_IP,
              CONNECTION_CHECK_ATTEMPTS,
              'Checking the ESP32 connection.'
            )}
            className="mt-3 w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm font-semibold text-white/80 hover:bg-white/10"
          >
            Retry connection check
          </button>
        )}

        {statusMessage && (
          <p role="status" className="mt-4 text-sm leading-relaxed text-blue-200">
            {statusMessage}
          </p>
        )}
        {errorMessage && (
          <p role="alert" className="mt-4 text-sm leading-relaxed text-red-300">
            {errorMessage}
          </p>
        )}

        <form onSubmit={handleSaveIp} className="mt-6 border-t border-white/10 pt-5">
          <label htmlFor="saved-esp32-ip" className="mb-2 block text-xs font-semibold uppercase tracking-wide text-white/60">
            ESP32 home Wi-Fi IP
          </label>
          <div className="flex gap-2">
            <input
              id="saved-esp32-ip"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={ipDraft}
              onChange={event => setIpDraft(event.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 font-mono text-sm text-white outline-none focus:border-blue-400/60"
            />
            <button
              type="submit"
              disabled={isConnecting}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm font-semibold text-white/80 hover:bg-white/10 disabled:opacity-50"
            >
              Save IP
            </button>
          </div>
          <button
            type="button"
            onClick={() => verifyStationConnection(
              normalizeESP32IP(esp32IP) || DEFAULT_ESP32_IP,
              1,
              'Checking the saved ESP32 IP.'
            )}
            disabled={isConnecting}
            className="mt-2 text-xs font-medium text-blue-200 underline underline-offset-2 disabled:opacity-50"
          >
            Check saved IP
          </button>
        </form>

        <p className="mt-5 text-xs leading-relaxed text-white/40">
          After credentials are accepted, switch this device to your home Wi-Fi manually. The ESP32&apos;s station IP is learned from its connected <code>/ping</code> response. If this page is loaded over HTTPS, browser mixed-content or local-network restrictions may block requests to the ESP32&apos;s HTTP API.
        </p>
      </section>
    </main>
  );
}
