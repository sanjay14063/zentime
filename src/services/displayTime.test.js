import { describe, expect, it } from 'vitest';
import {
  formatDisplayTime,
  formatDisplayTimeRange,
  roundMinutesForDisplay,
} from './normalization.js';

describe('display time rounding', () => {
  it('rounds to nearest 15 minutes', () => {
    expect(roundMinutesForDisplay(19 * 60 + 11)).toBe(19 * 60 + 15);
    expect(roundMinutesForDisplay(21 * 60 + 41)).toBe(21 * 60 + 45);
    expect(formatDisplayTime(19 * 60 + 11)).toBe('19:15');
    expect(formatDisplayTime(21 * 60 + 41)).toBe('21:45');
  });

  it('formats rounded ranges', () => {
    expect(formatDisplayTimeRange(19 * 60 + 11, 21 * 60 + 41)).toBe('19:15–21:45');
  });

  it('keeps end after start when rounding', () => {
    expect(formatDisplayTimeRange(19 * 60 + 14, 19 * 60 + 16)).toBe('19:15–19:15');
  });
});
