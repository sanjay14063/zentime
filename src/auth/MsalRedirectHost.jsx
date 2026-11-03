import { useEffect } from 'react';
import { initializeMsal } from './msalConfig';

/**
 * Runs MSAL initialize + handleRedirectPromise as soon as AuthProvider mounts,
 * including while Firebase auth is still loading, so the Microsoft callback
 * is not lost before Routes exist.
 */
const MsalRedirectHost = () => {
  useEffect(() => {
    initializeMsal().catch((error) => {
      console.error('Microsoft authentication failed to initialize:', error);
    });
  }, []);

  return null;
};

export default MsalRedirectHost;
