/** Allowed Morning Activation Buffer durations in minutes. */
export const MORNING_ACTIVATION_BUFFER_OPTIONS = [0, 15, 30, 45, 60];

/** Default buffer after wake before focus work may begin. */
export const DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES = 45;

/** Display title for synthetic morning buffer commitments and timetable blocks. */
export const MORNING_ROUTINE_BLOCK_TITLE = 'Morning Routine';

/**
 * Snap a raw value to an allowed preset (default 45).
 *
 * @param {unknown} value
 * @returns {number}
 */
export function normalizeMorningActivationBufferMinutes(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  if (MORNING_ACTIVATION_BUFFER_OPTIONS.includes(parsed)) return parsed;

  // Legacy free-form values — nearest allowed preset
  let nearest = DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES;
  let bestDistance = Infinity;
  for (const option of MORNING_ACTIVATION_BUFFER_OPTIONS) {
    if (option === 0) continue;
    const distance = Math.abs(parsed - option);
    if (distance < bestDistance) {
      bestDistance = distance;
      nearest = option;
    }
  }
  return nearest;
}

/**
 * @param {number} minutes
 * @returns {string}
 */
export function morningActivationBufferSettingLabel(minutes) {
  const normalized = normalizeMorningActivationBufferMinutes(minutes);
  if (normalized === 0) return 'None';
  if (normalized === 60) return '60 minutes';
  return `${normalized} minutes`;
}
