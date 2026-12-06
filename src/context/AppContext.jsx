import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import {
  DEFAULT_ESP32_IP,
  ESP32_IP_STORAGE_KEY,
  getESP32IP,
  normalizeESP32IP,
  setESP32IP as persistESP32IP,
} from '../utils/esp32';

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

  // Sync if another tab or external event changes the saved ESP32 address.
  useEffect(() => {
    const handleStorage = (e) => {
      if (e.key === ESP32_IP_STORAGE_KEY) {
        setESP32IP(normalizeESP32IP(e.newValue) || DEFAULT_ESP32_IP);
      }
    };

    const handleCustomUpdate = (e) => {
      if (e.detail) {
        setESP32IP(normalizeESP32IP(e.detail) || DEFAULT_ESP32_IP);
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
    const cleanIp = normalizeESP32IP(ip);
    if (!cleanIp) throw new Error('Enter a valid IPv4 address.');
    persistESP32IP(cleanIp);
    setESP32IP(cleanIp);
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
