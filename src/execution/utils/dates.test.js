import { describe, expect, it } from 'vitest';
import {
  addDaysToDateKey,
  daysBetweenDateKeys,
  msUntilNextLocalMidnight,
  resolveSchedulerHorizonDays,
} from './dates.js';

describe('daysBetweenDateKeys', () => {
  it('counts local calendar days, including Sunday to Monday', () => {
    expect(daysBetweenDateKeys('2026-08-09', '2026-08-10')).toBe(1);
    expect(daysBetweenDateKeys('2026-08-03', '2026-08-09')).toBe(6);
    expect(daysBetweenDateKeys('2026-08-09', '2026-08-09')).toBe(0);
  });
});

describe('msUntilNextLocalMidnight', () => {
  it('schedules the next local date boundary from 23:59', () => {
    const now = new Date(2026, 8, 20, 23, 59, 0, 0);
    const wait = msUntilNextLocalMidnight(now);
    expect(wait).toBeGreaterThan(50);
    expect(wait).toBeLessThanOrEqual(60_050);
  });
});

describe('resolveSchedulerHorizonDays', () => {
  it('keeps a 7-day window when planning starts today', () => {
    expect(resolveSchedulerHorizonDays({
      planFromDate: '2026-08-03',
      currentDateKey: '2026-08-03',
      requestedHorizonDays: 7,
    })).toBe(7);
  });

  it('extends past Sunday so today still gets a full forward window', () => {
    expect(resolveSchedulerHorizonDays({
      planFromDate: '2026-08-03',
      currentDateKey: '2026-08-09',
      requestedHorizonDays: 7,
    })).toBe(13);
    expect(addDaysToDateKey('2026-08-03', 12)).toBe('2026-08-15');
  });

  it('caps the range so searching future days cannot run unbounded', () => {
    expect(resolveSchedulerHorizonDays({
      planFromDate: '2026-01-01',
      currentDateKey: '2026-08-09',
      requestedHorizonDays: 7,
      maxHorizonDays: 28,
    })).toBe(28);
  });
});
