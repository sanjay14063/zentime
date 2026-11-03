import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { shiftMonthKey } from './pomodoroAnalytics.js';
import {
  STREAK_DAY_STATE,
  STREAK_POLICY,
  STREAK_STATUS,
  buildStreakMonth,
  computeStreak,
  sanitizeGraceLedger,
  selectStreakActivity,
} from './streaks.js';

const at = (dateKey, hour = 10, minute = 0) => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute);
};

const row = (id, dateKey, { minutes = 25, hour = 10, ...extra } = {}) => ({
  sessionId: id,
  phase: 'focus',
  status: 'completed',
  elapsedMs: minutes * 60_000,
  completedAt: at(dateKey, hour).toISOString(),
  localDateKey: dateKey,
  ...extra,
});

const streakFor = (activityDates, todayKey, graceLedger = []) =>
  computeStreak({ activityDates, graceLedger, todayKey });

describe('selectStreakActivity', () => {
  it('credits the first qualifying day', () => {
    const activity = selectStreakActivity([row('a', '2026-10-12')]);
    expect(activity.dates).toEqual(['2026-10-12']);
    const streak = streakFor(activity.dates, '2026-10-12');
    expect(streak).toMatchObject({
      status: STREAK_STATUS.ACTIVE,
      currentStreak: 1,
      longestStreak: 1,
      nextMilestone: 3,
    });
  });

  it('gives one day for several sessions on the same day', () => {
    const activity = selectStreakActivity([
      row('a', '2026-10-12', { hour: 8 }),
      row('b', '2026-10-12', { hour: 13 }),
      row('c', '2026-10-12', { hour: 22 }),
    ]);
    expect(activity.dates).toEqual(['2026-10-12']);
    expect(activity.days['2026-10-12']).toMatchObject({ sessions: 3, minutes: 75 });
  });

  it('ignores duplicate records of the same session', () => {
    const legacyAt = at('2026-10-11', 9).toISOString();
    const activity = selectStreakActivity([
      row('a', '2026-10-12'),
      row('a', '2026-10-12'),
      { id: 'x1', sessionType: 'focus', duration: 25, completed: true, createdAt: legacyAt },
      { id: 'x2', sessionType: 'focus', duration: 30, completed: true, createdAt: legacyAt },
    ]);
    expect(activity.dates).toEqual(['2026-10-11', '2026-10-12']);
    expect(activity.days['2026-10-12'].sessions).toBe(1);
    expect(activity.days['2026-10-11'].sessions).toBe(1);
  });

  it('does not count starts, breaks, interruptions, skips or unverifiable rows', () => {
    const activity = selectStreakActivity([
      row('break', '2026-10-01', { phase: 'shortBreak' }),
      row('interrupted', '2026-10-02', { status: 'interrupted', outcome: 'interrupted', interrupted: true }),
      row('skipped', '2026-10-03', { skipped: true }),
      row('not-completed', '2026-10-04', { status: undefined, completed: false }),
      { sessionId: 'no-phase', status: 'completed', elapsedMs: 1_500_000, completedAt: at('2026-10-05').toISOString() },
      { sessionId: 'no-time', phase: 'focus', status: 'completed', elapsedMs: 1_500_000 },
      { sessionId: 'no-duration', phase: 'focus', status: 'completed', completedAt: at('2026-10-06').toISOString() },
      row('unknown-time', '2026-10-07', { completionTimeKnown: false }),
      null,
      'garbage',
    ]);
    expect(activity.dates).toEqual([]);
  });

  it('applies the minimum focus length with the completion tolerance', () => {
    const minMs = STREAK_POLICY.minFocusMinutes * 60_000;
    const activity = selectStreakActivity([
      row('short', '2026-10-01', { minutes: 4 }),
      { ...row('edge', '2026-10-02'), elapsedMs: minMs - 100 },
      row('exact', '2026-10-03', { minutes: STREAK_POLICY.minFocusMinutes }),
    ]);
    expect(activity.dates).toEqual(['2026-10-02', '2026-10-03']);
  });

  it('credits a session only to its recorded local date', () => {
    const crossing = row('late', '2026-10-12', { hour: 0 });
    crossing.startedAt = at('2026-10-11', 23, 40).toISOString();
    crossing.completedAt = at('2026-10-12', 0, 15).toISOString();
    const stored = row('stored', '2026-10-09', { hour: 10 });
    stored.completedAt = at('2026-10-10', 1).toISOString();
    const activity = selectStreakActivity([crossing, stored]);
    expect(activity.dates).toEqual(['2026-10-09', '2026-10-12']);
    expect(activity.inferredDateCount).toBe(0);
  });

  it('falls back to the device-local completion date for legacy rows and flags it', () => {
    const activity = selectStreakActivity([
      { sessionType: 'focus', duration: 25, completed: true, createdAt: at('2026-10-10', 21).toISOString() },
      { ...row('bad-key', '2026-10-11'), localDateKey: '2026-02-30' },
    ]);
    expect(activity.dates).toEqual(['2026-10-10', '2026-10-11']);
    expect(activity.inferredDateCount).toBe(2);
    expect(activity.days['2026-10-10'].inferredDate).toBe(true);
  });
});

describe('computeStreak', () => {
  it('counts consecutive days', () => {
    const streak = streakFor(['2026-10-10', '2026-10-11', '2026-10-12'], '2026-10-12');
    expect(streak).toMatchObject({
      status: STREAK_STATUS.ACTIVE,
      currentStreak: 3,
      longestStreak: 3,
      currentStreakStartKey: '2026-10-10',
      nextMilestone: 7,
      graceDates: [],
    });
  });

  it('keeps the streak when the app opens just after midnight', () => {
    const streak = streakFor(['2026-10-10', '2026-10-11'], '2026-10-12');
    expect(streak.status).toBe(STREAK_STATUS.AT_RISK);
    expect(streak.currentStreak).toBe(2);
    expect(streak.graceToPersist).toEqual([]);
  });

  it('accepts unsorted, duplicated and invalid inputs', () => {
    const streak = streakFor(
      ['2026-10-12', 'nope', '2026-10-10', '2026-10-11', '2026-10-11', '2026-02-30', null],
      '2026-10-12',
    );
    expect(streak.activityDates).toEqual(['2026-10-10', '2026-10-11', '2026-10-12']);
    expect(streak.currentStreak).toBe(3);
  });

  it('ignores activity dated after today', () => {
    const streak = streakFor(['2026-10-11', '2026-10-13'], '2026-10-12');
    expect(streak.activityDates).toEqual(['2026-10-11']);
    expect(streak.status).toBe(STREAK_STATUS.AT_RISK);
  });

  it('covers a single missed day with a grace day once the next day has activity', () => {
    const streak = streakFor(['2026-10-09', '2026-10-10', '2026-10-12'], '2026-10-12');
    expect(streak).toMatchObject({
      status: STREAK_STATUS.ACTIVE,
      currentStreak: 3,
      graceDates: ['2026-10-11'],
      graceToPersist: ['2026-10-11'],
      graceAvailable: false,
      nextGraceDate: '2026-10-18',
    });
    expect(streak.activityDates).not.toContain('2026-10-11');
  });

  it('does not consume grace while today is still open', () => {
    const streak = streakFor(['2026-10-09', '2026-10-10'], '2026-10-12');
    expect(streak).toMatchObject({
      status: STREAK_STATUS.PRESERVED,
      currentStreak: 2,
      pendingGraceDate: '2026-10-11',
      graceDates: [],
      graceToPersist: [],
    });
  });

  it('breaks when the day after a miss also ends without activity, leaving grace unspent', () => {
    const streak = streakFor(['2026-10-09', '2026-10-10'], '2026-10-13');
    expect(streak).toMatchObject({
      status: STREAK_STATUS.BROKEN,
      currentStreak: 0,
      previousStreak: 2,
      longestStreak: 2,
      graceDates: [],
      graceAvailable: true,
      nextMilestone: 3,
    });
  });

  it('breaks across multiple missed days', () => {
    const streak = streakFor(['2026-10-05', '2026-10-06', '2026-10-09'], '2026-10-09');
    expect(streak.currentStreak).toBe(1);
    expect(streak.longestStreak).toBe(2);
    expect(streak.graceDates).toEqual([]);
  });

  it('breaks on a second miss inside the same 7-day period and replenishes after it', () => {
    const base = ['2026-10-01', '2026-10-02', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08'];

    const exhausted = streakFor([...base, '2026-10-10'], '2026-10-10');
    expect(exhausted.graceDates).toEqual(['2026-10-03']);
    expect(exhausted.currentStreak).toBe(1);
    expect(exhausted.longestStreak).toBe(7);

    const replenished = streakFor([...base, '2026-10-09', '2026-10-11'], '2026-10-11');
    expect(replenished.graceDates).toEqual(['2026-10-03', '2026-10-10']);
    expect(replenished.currentStreak).toBe(9);
  });

  it('reports a pending miss as broken when grace is still recharging', () => {
    const streak = streakFor(['2026-10-01', '2026-10-03', '2026-10-04', '2026-10-05'], '2026-10-07');
    expect(streak.graceDates).toEqual(['2026-10-02']);
    expect(streak.status).toBe(STREAK_STATUS.BROKEN);
    expect(streak.pendingGraceDate).toBeNull();
    expect(streak.nextGraceDate).toBe('2026-10-09');
  });

  it('finds the longest streak anywhere in history', () => {
    const streak = streakFor(
      ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-03-01', '2026-10-12'],
      '2026-10-12',
    );
    expect(streak.longestStreak).toBe(4);
    expect(streak.currentStreak).toBe(1);
  });

  it('returns an empty state for users without history', () => {
    expect(streakFor([], '2026-10-12')).toMatchObject({
      status: STREAK_STATUS.NONE,
      currentStreak: 0,
      longestStreak: 0,
      graceAvailable: true,
      nextGraceDate: null,
      nextMilestone: 3,
    });
  });

  it('stops offering a milestone after the last one', () => {
    const dates = Array.from({ length: 365 }, (_, i) => {
      const d = new Date(2025, 9, 13 + i);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    const streak = streakFor(dates, dates[dates.length - 1]);
    expect(streak.currentStreak).toBe(365);
    expect(streak.nextMilestone).toBeNull();
  });

  describe('calendar boundaries', () => {
    it('continues across month and year boundaries', () => {
      expect(streakFor(['2026-09-30', '2026-10-01'], '2026-10-01').currentStreak).toBe(2);
      expect(streakFor(['2025-12-31', '2026-01-01'], '2026-01-01').currentStreak).toBe(2);
      expect(streakFor(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-01').currentStreak).toBe(3);
    });

    it('bridges a missed last day of the month or year', () => {
      const month = streakFor(['2026-09-29', '2026-10-01'], '2026-10-01');
      expect(month.graceDates).toEqual(['2026-09-30']);
      expect(month.currentStreak).toBe(2);
      const year = streakFor(['2025-12-30', '2026-01-01'], '2026-01-01');
      expect(year.graceDates).toEqual(['2025-12-31']);
    });
  });

  describe('daylight saving time', () => {
    const { env } = globalThis.process;
    const originalTz = env.TZ;
    beforeAll(() => { env.TZ = 'America/New_York'; });
    afterAll(() => {
      if (originalTz === undefined) delete env.TZ;
      else env.TZ = originalTz;
    });

    it('treats 23- and 25-hour days as one calendar day', () => {
      expect(new Date(2026, 2, 9).getTime() - new Date(2026, 2, 8).getTime()).toBe(23 * 3_600_000);
      expect(new Date(2026, 10, 2).getTime() - new Date(2026, 10, 1).getTime()).toBe(25 * 3_600_000);
      expect(streakFor(['2026-03-07', '2026-03-08', '2026-03-09'], '2026-03-09').currentStreak).toBe(3);
      expect(streakFor(['2026-10-31', '2026-11-01', '2026-11-02'], '2026-11-02').currentStreak).toBe(3);
      expect(streakFor(['2026-03-07', '2026-03-09'], '2026-03-09').graceDates).toEqual(['2026-03-08']);
    });

    it('dates legacy sessions near midnight on transition days by local calendar', () => {
      const activity = selectStreakActivity([
        { sessionType: 'focus', duration: 25, completed: true, createdAt: new Date(2026, 2, 8, 23, 30).toISOString() },
        { sessionType: 'focus', duration: 25, completed: true, createdAt: new Date(2026, 2, 9, 0, 30).toISOString() },
        { sessionType: 'focus', duration: 25, completed: true, createdAt: new Date(2026, 10, 1, 23, 45).toISOString() },
      ]);
      expect(activity.dates).toEqual(['2026-03-08', '2026-03-09', '2026-11-01']);
    });

    it('spaces grace days by calendar days across a transition', () => {
      const streak = streakFor(
        ['2026-03-04', '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10', '2026-03-11', '2026-03-13'],
        '2026-03-13',
      );
      expect(streak.graceDates).toEqual(['2026-03-05', '2026-03-12']);
      expect(streak.currentStreak).toBe(8);
    });
  });

  describe('grace ledger', () => {
    const history = ['2026-10-01', '2026-10-02', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-11'];

    it('is idempotent across refreshes once consumed grace is recorded', () => {
      const first = streakFor(history, '2026-10-11');
      expect(first.graceToPersist).toEqual(['2026-10-03', '2026-10-10']);
      const refreshed = streakFor(history, '2026-10-11', first.graceToPersist);
      expect(refreshed.graceToPersist).toEqual([]);
      expect({ ...refreshed, graceToPersist: [] }).toEqual({ ...first, graceToPersist: [] });
      expect(streakFor(history, '2026-10-11', first.graceToPersist)).toEqual(refreshed);
    });

    it('gives multiple tabs the same grace and no extra allowance', () => {
      const tabA = streakFor(history, '2026-10-11');
      const tabB = streakFor(history, '2026-10-11');
      expect(tabB.graceToPersist).toEqual(tabA.graceToPersist);
      const merged = [...new Set([...tabA.graceToPersist, ...tabB.graceToPersist])];
      const after = streakFor(history, '2026-10-11', merged);
      expect(after.graceDates).toEqual(tabA.graceDates);
      expect(after.graceToPersist).toEqual([]);
    });

    it('honours only the earliest of conflicting ledger dates', () => {
      const dates = ['2026-10-01', '2026-10-03', '2026-10-04', '2026-10-06'];
      const streak = streakFor(dates, '2026-10-06', ['2026-10-05', '2026-10-02']);
      expect(streak.graceDates).toEqual(['2026-10-02']);
      expect(streak.currentStreak).toBe(1);
    });

    it('keeps a recorded grace day when older history arrives later', () => {
      const late = ['2026-10-03', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-11'];
      expect(streakFor(late, '2026-10-11').graceDates).toEqual(['2026-10-04']);
      const kept = streakFor(late, '2026-10-11', ['2026-10-10']);
      expect(kept.graceDates).toEqual(['2026-10-10']);
      expect(kept.currentStreak).toBe(6);
      expect(kept.graceToPersist).toEqual([]);
    });

    it('ignores recorded dates that no longer bridge a single missed day', () => {
      const streak = streakFor(['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-06', '2026-10-08'], '2026-10-08', ['2026-10-02', '2026-10-04']);
      expect(streak.graceDates).toEqual(['2026-10-07']);
      expect(streak.graceToPersist).toEqual(['2026-10-07']);
    });

    it('treats missing or malformed preferences as an empty ledger', () => {
      for (const ledger of [undefined, null, 'x', 42, {}, ['2026-13-01', 7, null, '2026-10-11', '2026-10-11']]) {
        expect(sanitizeGraceLedger(ledger)).toEqual(Array.isArray(ledger) ? ['2026-10-11'] : []);
        expect(() => streakFor(['2026-10-12'], '2026-10-12', ledger)).not.toThrow();
      }
    });
  });
});

describe('buildStreakMonth', () => {
  const activity = selectStreakActivity([
    row('a', '2026-10-01'),
    row('b', '2026-10-01', { hour: 15 }),
    row('c', '2026-10-03'),
    row('d', '2026-10-09'),
  ]);
  const streak = streakFor(activity.dates, '2026-10-12');

  it('aligns weekdays Monday-first and fills whole weeks', () => {
    const month = buildStreakMonth({ monthKey: '2026-10', todayKey: '2026-10-12', activity, streak });
    expect(month.label).toBe('October 2026');
    expect(month.weekdays[0]).toBe('Mon');
    expect(month.weeks[0].slice(0, 3)).toEqual([null, null, null]);
    expect(month.weeks[0][3].dateKey).toBe('2026-10-01');
    expect(month.weeks.every((week) => week.length === 7)).toBe(true);
    expect(month.weeks.flat().filter(Boolean)).toHaveLength(31);
  });

  it('handles month lengths, leap years and year boundaries', () => {
    const feb = buildStreakMonth({ monthKey: '2026-02', todayKey: '2026-10-12' });
    expect(feb.weeks[0].findIndex(Boolean)).toBe(6);
    expect(feb.weeks.flat().filter(Boolean)).toHaveLength(28);
    expect(buildStreakMonth({ monthKey: '2028-02', todayKey: '2028-03-01' }).weeks.flat().filter(Boolean)).toHaveLength(29);
    const january = buildStreakMonth({ monthKey: shiftMonthKey('2026-12', 1), todayKey: '2027-01-15' });
    expect(january.label).toBe('January 2027');
    expect(january.weeks[0].findIndex(Boolean)).toBe(4);
  });

  it('marks focus, grace, inactive, future days and today', () => {
    const month = buildStreakMonth({ monthKey: '2026-10', todayKey: '2026-10-12', activity, streak });
    const cell = (day) => month.weeks.flat().find((c) => c?.day === day);
    expect(cell(1)).toMatchObject({ state: STREAK_DAY_STATE.FOCUS, sessions: 2 });
    expect(cell(2).state).toBe(STREAK_DAY_STATE.GRACE);
    expect(cell(4).state).toBe(STREAK_DAY_STATE.INACTIVE);
    expect(cell(12)).toMatchObject({ state: STREAK_DAY_STATE.INACTIVE, isToday: true });
    expect(cell(13).state).toBe(STREAK_DAY_STATE.FUTURE);
    expect(cell(12).label).toBe('Monday, October 12, 2026: today, no focus session yet');
    expect(cell(1).label).toBe('Thursday, October 1, 2026: 2 focus sessions, 50 minutes');
    expect(cell(2).label).toContain('grace day');
    expect(month).toMatchObject({ focusDays: 3, graceDays: 1 });
  });

  it('shows a pending grace day distinctly', () => {
    const pending = streakFor(['2026-10-10'], '2026-10-12');
    const month = buildStreakMonth({ monthKey: '2026-10', todayKey: '2026-10-12', activity: {}, streak: pending });
    expect(month.weeks.flat().find((c) => c?.day === 11).state).toBe(STREAK_DAY_STATE.GRACE_PENDING);
  });
});
