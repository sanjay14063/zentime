export const GA_MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]+$/i;

export function normalizeMeasurementId(value) {
  return String(value ?? '').trim();
}

export function isValidGaMeasurementId(value) {
  return GA_MEASUREMENT_ID_PATTERN.test(normalizeMeasurementId(value));
}

/**
 * Production builds must receive a GA4 measurement ID at Vite compile time.
 * Development may omit it so Analytics can stay disabled locally.
 *
 * @param {unknown} value
 * @param {{ command?: string, mode?: string }} [context]
 */
export function assertProductionMeasurementId(value, { command, mode } = {}) {
  if (command !== 'build' || mode !== 'production') return;
  if (isValidGaMeasurementId(value)) return;
  throw new Error(
    'Production build requires VITE_FIREBASE_MEASUREMENT_ID as a GA4 Measurement ID (G-XXXXXXXXXX).',
  );
}
