import { useEffect, useState } from 'react';
import {
  loadSchedulingPreferences,
  SCHEDULING_PREFERENCES_CHANGED_EVENT,
} from '../services/schedulingPreferences';
import { AUTH_UID_CHANGED_EVENT } from '../services/authSession';
import { normalizeExecutionIntensity } from '../execution/config/executionIntensityProfiles.js';

/**
 * Reactive execution intensity from local scheduling preferences.
 *
 * @returns {import('../execution/config/executionIntensityProfiles.js').ExecutionIntensityLevel}
 */
export function useExecutionIntensity() {
  const [intensity, setIntensity] = useState(
    () => normalizeExecutionIntensity(loadSchedulingPreferences().executionIntensity),
  );

  useEffect(() => {
    const sync = () => {
      setIntensity(normalizeExecutionIntensity(loadSchedulingPreferences().executionIntensity));
    };

    window.addEventListener(SCHEDULING_PREFERENCES_CHANGED_EVENT, sync);
    window.addEventListener(AUTH_UID_CHANGED_EVENT, sync);
    return () => {
      window.removeEventListener(SCHEDULING_PREFERENCES_CHANGED_EVENT, sync);
      window.removeEventListener(AUTH_UID_CHANGED_EVENT, sync);
    };
  }, []);

  return intensity;
}
