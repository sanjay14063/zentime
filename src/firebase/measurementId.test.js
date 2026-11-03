import { describe, expect, it } from 'vitest';
import {
  assertProductionMeasurementId,
  isValidGaMeasurementId,
} from './measurementId.js';

describe('measurement ID validation', () => {
  it('accepts GA4 measurement IDs and rejects placeholders', () => {
    expect(isValidGaMeasurementId('G-ABC123XYZ')).toBe(true);
    expect(isValidGaMeasurementId('g-abc123xyz')).toBe(true);
    expect(isValidGaMeasurementId('')).toBe(false);
    expect(isValidGaMeasurementId('your_firebase_measurement_id_here')).toBe(false);
    expect(isValidGaMeasurementId('UA-123456-1')).toBe(false);
  });

  it('fails production builds when the ID is missing and leaves development usable', () => {
    expect(() => assertProductionMeasurementId('', { command: 'serve', mode: 'development' }))
      .not.toThrow();
    expect(() => assertProductionMeasurementId('', { command: 'build', mode: 'development' }))
      .not.toThrow();
    expect(() => assertProductionMeasurementId('G-ABC123XYZ', { command: 'build', mode: 'production' }))
      .not.toThrow();
    expect(() => assertProductionMeasurementId('', { command: 'build', mode: 'production' }))
      .toThrow(/VITE_FIREBASE_MEASUREMENT_ID/);
  });
});
