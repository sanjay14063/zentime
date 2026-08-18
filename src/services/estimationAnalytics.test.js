import { describe, expect, it } from 'vitest';
import {
  buildEstimationAnalyticsRecord,
  computeEstimationError,
  formatEstimationError,
  serializeEstimationAnalytics,
} from './estimationAnalytics.js';

describe('estimationAnalytics', () => {
  it('computes estimation error as actual minus estimated', () => {
    expect(computeEstimationError(72, 60)).toBe(12);
    expect(computeEstimationError(45, 60)).toBe(-15);
    expect(computeEstimationError(null, 60)).toBeNull();
  });

  it('formats signed error labels', () => {
    expect(formatEstimationError(12)).toBe('+12 min');
    expect(formatEstimationError(-8)).toBe('-8 min');
    expect(formatEstimationError(0)).toBe('0 min');
  });

  it('builds analytics records without using them for learning', () => {
    const record = buildEstimationAnalyticsRecord({
      estimatedDuration: 60,
      actualDuration: 72,
      estimateSource: 'KEYWORD_LIBRARY',
      estimateConfidence: 'MEDIUM',
    });

    expect(record.estimationErrorMinutes).toBe(12);
    expect(record.hasActualDuration).toBe(true);
    expect(record.hasEstimate).toBe(true);
  });

  it('serializes error for persistence', () => {
    expect(serializeEstimationAnalytics({
      estimatedDuration: 60,
      actualDuration: 72,
    })).toEqual({ estimationErrorMinutes: 12 });
  });
});
