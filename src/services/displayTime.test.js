import { describe, expect, it } from 'vitest';
import { roundMinutesForDisplay, formatDisplayTime, formatDisplayTimeRange } from './normalization.js';

describe('display time', () => {
  it('shows the actual stored minutes by default', () => {
    expect(formatDisplayTime(16 * 60 + 32)).toBe('16:32');
    expect(formatDisplayTimeRange(16 * 60 + 35, 17 * 60 + 20)).toBe('16:35–17:20');
  });

  it('can still round when a caller passes a step', () => {
    expect(roundMinutesForDisplay(19 * 60 + 11, 15)).toBe(19 * 60 + 15);
    expect(formatDisplayTime(19 * 60 + 11, 15)).toBe('19:15');
  });
});
