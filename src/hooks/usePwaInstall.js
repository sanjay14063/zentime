import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  consumeInstallQueryParam,
  dismissInstallIntentBanner,
  ensurePwaInstallListeners,
  getPwaInstallSnapshot,
  getServerPwaInstallSnapshot,
  promptPwaInstall,
  subscribePwaInstall,
} from '../pwa/pwaInstall';

export function usePwaInstall() {
  const snapshot = useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallSnapshot,
    getServerPwaInstallSnapshot,
  );

  useEffect(() => {
    ensurePwaInstallListeners();
    consumeInstallQueryParam();
  }, []);

  const install = useCallback(() => promptPwaInstall(), []);
  const dismissIntent = useCallback(() => dismissInstallIntentBanner(), []);

  return {
    ...snapshot,
    install,
    dismissIntent,
  };
}
