import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { getESP32IP, formatIp, isStaleIp, DEFAULT_ESP32_IP } from '../utils/esp32';

const AppContext = createContext(null);

export const DEFAULT_MOTION = {
  startAngle: -45,
  endAngle: 45,
  delay: 30,
  pauseDuration: 2,
  preset: null,
};

export function AppProvider({ children }) {
  const [page, setPageInternal] = useState('home');
  const [prevPage, setPrevPage] = useState('home');
  const [motion, setMotion] = useState(DEFAULT_MOTION);
  const [esp32IP, setESP32IP] = useState(() => {
    return getESP32IP();
  });
  const [espConnected, setEspConnected] = useState(false);
  const [currentPreset, setCurrentPreset] = useState(null);

  // Sync if another tab or external event changes esp32_ip in localStorage
  useEffect(() => {
    const handleStorage = (e) => {
      if (e.key === 'esp32_ip' && e.newValue) {
        const clean = formatIp(e.newValue);
        if (!isStaleIp(clean)) {
          setESP32IP(clean);
        } else {
          setESP32IP(DEFAULT_ESP32_IP);
        }
      }
    };

    const handleCustomUpdate = (e) => {
      if (e.detail) {
        const clean = formatIp(e.detail);
        if (!isStaleIp(clean)) {
          setESP32IP(clean);
        }
      }
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('esp32_ip_updated', handleCustomUpdate);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('esp32_ip_updated', handleCustomUpdate);
    };
  }, []);

  const setPage = useCallback((newPage) => {
    setPageInternal(current => {
      setPrevPage(current);
      return newPage;
    });
  }, []);

  const updateMotion = useCallback((updates) => {
    setMotion(prev => ({ ...prev, ...updates }));
  }, []);

  const updateESP32IP = useCallback((ip) => {
    if (!ip) return;
    const cleanIp = formatIp(ip);
    if (isStaleIp(cleanIp)) {
      setESP32IP(DEFAULT_ESP32_IP);
      localStorage.setItem('esp32_ip', DEFAULT_ESP32_IP);
      return;
    }
    setESP32IP(cleanIp);
    localStorage.setItem('esp32_ip', cleanIp);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('esp32_ip_updated', { detail: cleanIp }));
    }
    fetch('/api/set-esp32-ip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ip: cleanIp }),
    }).catch(() => {});
  }, []);

  return (
    <AppContext.Provider value={{
      page,
      setPage,
      prevPage,
      motion,
      updateMotion,
      esp32IP,
      updateESP32IP,
      espConnected,
      setEspConnected,
      currentPreset,
      setCurrentPreset
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
