import { describe, expect, it } from 'vitest';
import { buildPomodoroAnalytics } from './pomodoroAnalytics.js';

describe('buildPomodoroAnalytics', () => {
  it('ignores breaks, skips, and missing durations instead of inventing 25 minutes', () => {
    const now = new Date('2026-09-21T20:00:00');
    const stats = buildPomodoroAnalytics([
      { sessionType: 'focus', completed: true, duration: 25, createdAt: '2026-09-21T10:00:00' },
      { sessionType: 'shortBreak', completed: true, duration: 5, createdAt: '2026-09-21T10:25:00' },
      { sessionType: 'focus', skipped: true, completed: false, duration: 12, createdAt: '2026-09-21T11:00:00' },
      { sessionType: 'focus', completed: true, createdAt: '2026-09-21T12:00:00' },
    ], now);

    expect(stats.today).toBe(1);
    expect(stats.todayMinutes).toBe(25);
    expect(stats.totalFocus).toBe(1);
    expect(stats.lifetime.unverifiableRecords).toBe(1);
    const todayBar = stats.dailyCounts.find((day) => day.date === stats.todayKey);
    expect(todayBar?.minutes).toBe(25);
    expect(todayBar?.count).toBe(1);
  });

  it('buckets hours in local time', () => {
    const now = new Date('2026-09-21T20:00:00');
    const stats = buildPomodoroAnalytics([
      {
        sessionType: 'focus',
        completed: true,
        duration: 25,
        completedAt: new Date(2026, 8, 21, 19, 5, 0),
      },
    ], now);
    expect(stats.hourBuckets[19].count).toBe(1);
    expect(stats.maxDailyMinutes).toBeGreaterThanOrEqual(25);
  });
});
