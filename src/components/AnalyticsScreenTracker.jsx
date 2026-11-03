import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { isMicrosoftAuthCallbackPath } from '../auth/msalConfig';
import { screenNameFromPathname, trackScreenView } from '../services/analytics';

export default function AnalyticsScreenTracker() {
  const location = useLocation();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    const unauthenticated = !user && !isMicrosoftAuthCallbackPath(location.pathname);
    trackScreenView(screenNameFromPathname(location.pathname, { unauthenticated }));
  }, [loading, user, location.pathname]);

  return null;
}
