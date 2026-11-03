import {
  DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES,
  MORNING_ACTIVATION_BUFFER_OPTIONS,
  normalizeMorningActivationBufferMinutes,
} from '../execution/config/morningActivationBuffer.js';
import { normalizeExecutionIntensity } from '../execution/config/executionIntensityProfiles.js';
import { currentAuthUid, readUserScopedItem, writeUserScopedItem } from './authSession';

const STORAGE_KEY = 'zentime_scheduling_preferences';

export { MORNING_ACTIVATION_BUFFER_OPTIONS, DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES };

export const defaultSchedulingPreferences = {
  morningBufferMinutes: DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES,
  windDownMinutes: 60,
  enableWindDown: true,
  showFullDay: false,
  executionIntensity: 'PRODUCTIVE',
};

export const SCHEDULING_PREFERENCES_CHANGED_EVENT = 'zentime:scheduling-preferences-changed';

/**
 * @returns {typeof defaultSchedulingPreferences}
 */
export function loadSchedulingPreferences() {
  if (typeof window === 'undefined' || !currentAuthUid()) {
    return { ...defaultSchedulingPreferences };
  }
  try {
    const raw = readUserScopedItem(STORAGE_KEY);
    if (!raw) return { ...defaultSchedulingPreferences };
    const parsed = JSON.parse(raw);
    const morningBufferMinutes = parsed.enableMorningBuffer === false
      ? 0
      : normalizeMorningActivationBufferMinutes(
        parsed.morningBufferMinutes ?? DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES
      );

    return {
      ...defaultSchedulingPreferences,
      ...parsed,
      morningBufferMinutes,
      windDownMinutes: Number(parsed.windDownMinutes ?? defaultSchedulingPreferences.windDownMinutes),
      enableWindDown: parsed.enableWindDown !== false,
      showFullDay: parsed.showFullDay === true,
      executionIntensity: normalizeExecutionIntensity(parsed.executionIntensity),
    };
  } catch {
    return { ...defaultSchedulingPreferences };
  }
}

/**
 * @param {Partial<typeof defaultSchedulingPreferences>} prefs
 */
export function saveSchedulingPreferences(prefs) {
  if (typeof window === 'undefined' || !currentAuthUid()) return;
  try {
    const existing = loadSchedulingPreferences();
    const morningBufferMinutes = normalizeMorningActivationBufferMinutes(
      prefs.morningBufferMinutes ?? existing.morningBufferMinutes
    );
    writeUserScopedItem(
      STORAGE_KEY,
      JSON.stringify({
        ...existing,
        ...prefs,
        morningBufferMinutes,
        executionIntensity: normalizeExecutionIntensity(
          prefs.executionIntensity ?? existing.executionIntensity
        ),
      }),
    );
    window.dispatchEvent(new CustomEvent(SCHEDULING_PREFERENCES_CHANGED_EVENT));
  } catch {
    // ignore
  }
}

/**
 * Settings shape consumed by the execution engine.
 *
 * @param {Partial<typeof defaultSchedulingPreferences>} [prefs]
 * @returns {Record<string, unknown>}
 */
export function schedulingPreferencesToEngineSettings(prefs = loadSchedulingPreferences()) {
  return {
    morningBufferMinutes: prefs.morningBufferMinutes,
    morningActivationBufferMinutes: prefs.morningBufferMinutes,
    windDownMinutes: prefs.windDownMinutes,
    enableWindDown: prefs.enableWindDown,
    executionIntensity: normalizeExecutionIntensity(prefs.executionIntensity),
  };
}
