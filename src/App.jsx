import { useEffect, useState } from 'react';
import { useApp } from './context/AppContext';
import HomePage from './pages/HomePage';
import WifiSetupPage from './pages/WifiSetupPage';
import MotionSetupPage from './pages/MotionSetupPage';
import SpeedControlPage from './pages/SpeedControlPage';
import CapturePage from './pages/CapturePage';
import MyShotsPage from './pages/MyShotsPage';
import VaultPage from './pages/CaptureVault';
import AiControlPage from './pages/AIControlPage';
import { normalizeESP32IP, pingESP32 } from './utils/esp32';

export default function App() {
  const { page, esp32IP, updateESP32IP, espConnected, setEspConnected } = useApp();
  const [initialCheckComplete, setInitialCheckComplete] = useState(false);
  const isHome = page === 'home' || page === 'manual-control';

  useEffect(() => {
    const controller = new AbortController();
    let isCurrent = true;

    pingESP32(esp32IP, { signal: controller.signal, silent: true })
      .then(data => {
        if (!isCurrent) return;
        const reportedIP = normalizeESP32IP(data.ip);
        if (!reportedIP) {
          setEspConnected(false);
          return;
        }
        if (reportedIP !== esp32IP) updateESP32IP(reportedIP);
        setEspConnected(true);
      })
      .catch(() => {
        if (isCurrent) setEspConnected(false);
      })
      .finally(() => {
        if (isCurrent) setInitialCheckComplete(true);
      });

    return () => {
      isCurrent = false;
      controller.abort();
    };
  }, [esp32IP, updateESP32IP, setEspConnected]);

  if (!initialCheckComplete) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black px-5 text-center text-sm text-white/60">
        Checking RoboCam connection…
      </div>
    );
  }

  if (!espConnected) return <WifiSetupPage />;

  return (
    <>
      {/* Cinematic focus background overlay */}
      <div 
        className={`fixed inset-0 pointer-events-none transition-all duration-700 ease-in-out z-[-1] ${
          !isHome ? 'bg-black/60 backdrop-blur-[3px]' : 'bg-black/0 backdrop-blur-0'
        }`}
      />

      <div className={`max-w-md mx-auto min-h-screen transition-all duration-700 ${!isHome ? 'page-focused' : ''}`}>
        {(page === 'home' || page === 'manual-control') && <HomePage />}
        {page === 'motion' && <MotionSetupPage />}
        {page === 'speed' && <SpeedControlPage />}
        {page === 'capture' && <CapturePage />}
        {page === 'shots' && <MyShotsPage />}
        {page === 'vault' && <VaultPage />}
        {page === 'ai-control' && <AiControlPage />}
      </div>
    </>
  );
}
