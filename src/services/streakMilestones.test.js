import { describe, expect, it } from 'vitest';
import { addDaysToDateKey } from '../execution/utils/dates.js';
import { STREAK_POLICY, computeStreak } from './streaks.js';
import {
  DEFAULT_FLAME_ACCENT,
  FLAME_ACCENTS,
  STREAK_MILESTONES,
  STREAK_MILESTONE_DAYS,
  buildMilestoneView,
  milestoneAnnouncement,
  milestonesToAnnounce,
  reachedMilestones,
  resolveFlameAccent,
  sanitizeEarnedMilestones,
  unlockedAccents,
  unrecordedMilestones,
} from './streakMilestones.js';

const consecutive = (start, count) => Array.from({ length: count }, (_, i) => addDaysToDateKey(start, i));
const streakOf = (dates, todayKey = dates[dates.length - 1], graceLedger = []) =>
  computeStreak({ activityDates: dates, graceLedger, todayKey });

describe('milestone configuration', () => {
  it('defines the six milestones in one place and drives the streak policy', () => {
    expect(STREAK_MILESTONE_DAYS).toEqual([3, 7, 14, 30, 60, 100]);
    expect(STREAK_POLICY.milestones).toBe(STREAK_MILESTONE_DAYS);
    expect(new Set(STREAK_MILESTONES.map((m) => m.accent)).size).toBe(6);
    STREAK_MILESTONES.forEach((m) => {
      expect(m.badge).toBeTruthy();
      expect(m.message.length).toBeLessThan(80);
    });
    expect(FLAME_ACCENTS.map((a) => a.id)).toEqual([DEFAULT_FLAME_ACCENT, ...STREAK_MILESTONES.map((m) => m.accent)]);
  });

  it('reports the next milestone from the same list', () => {
    expect(streakOf(consecutive('2026-01-01', 30)).nextMilestone).toBe(60);
    expect(streakOf(consecutive('2026-01-01', 60)).nextMilestone).toBe(100);
    expect(streakOf(consecutive('2026-01-01', 100)).nextMilestone).toBeNull();
  });
});

describe('reachedMilestones', () => {
  it.each(STREAK_MILESTONE_DAYS)('awards the %i-day milestone exactly at the threshold', (days) => {
    const before = reachedMilestones(streakOf(consecutive('2026-01-01', days - 1)));
    expect(before.map((m) => m.days)).not.toContain(days);

    const dates = consecutive('2026-01-01', days);
    const at = reachedMilestones(streakOf(dates));
    expect(at.find((m) => m.days === days)).toEqual({ days, reachedOn: dates[days - 1], graceDays: 0 });
    expect(at.map((m) => m.days)).toEqual(STREAK_MILESTONE_DAYS.filter((d) => d <= days));
  });

  it('lets a grace day keep the run unbroken without counting it as a focus day', () => {
    const bridged = streakOf(['2026-10-01', '2026-10-02', '2026-10-04']);
    expect(bridged.graceDates).toEqual(['2026-10-03']);
    expect(reachedMilestones(bridged)).toEqual([{ days: 3, reachedOn: '2026-10-04', graceDays: 1 }]);

    const twoFocusDays = streakOf(['2026-10-01', '2026-10-03']);
    expect(twoFocusDays.graceDates).toEqual(['2026-10-02']);
    expect(reachedMilestones(twoFocusDays)).toEqual([]);
  });

  it('only counts grace days used before the milestone day', () => {
    const dates = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-05', '2026-10-06'];
    expect(reachedMilestones(streakOf(dates))).toEqual([{ days: 3, reachedOn: '2026-10-03', graceDays: 0 }]);
  });

  it('does not join runs separated by more than one missed day', () => {
    expect(reachedMilestones(streakOf(['2026-10-01', '2026-10-02', '2026-10-05']))).toEqual([]);
  });

  it('finds milestones reached in earlier runs, dated when they happened', () => {
    const past = consecutive('2026-09-01', 8);
    const streak = streakOf([...past, '2026-10-12']);
    expect(streak.currentStreak).toBe(1);
    expect(reachedMilestones(streak)).toEqual([
      { days: 3, reachedOn: '2026-09-03', graceDays: 0 },
      { days: 7, reachedOn: '2026-09-07', graceDays: 0 },
    ]);
  });

  it('gives the same result on every recalculation', () => {
    const dates = consecutive('2026-10-01', 7);
    const first = reachedMilestones(streakOf(dates));
    for (let i = 0; i < 5; i += 1) expect(reachedMilestones(streakOf(dates))).toEqual(first);
  });
});

describe('earned milestone records', () => {
  it('treats missing or malformed data as no rewards', () => {
    for (const value of [undefined, null, 'x', [], 42]) expect(sanitizeEarnedMilestones(value)).toEqual({});
    expect(sanitizeEarnedMilestones({
      3: { reachedOn: '2026-10-03', graceDays: 1 },
      7: { reachedOn: 'soon' },
      50: { reachedOn: '2026-10-03' },
      14: { reachedOn: '2026-10-20', graceDays: -2 },
    })).toEqual({
      3: { days: 3, reachedOn: '2026-10-03', graceDays: 1 },
      14: { days: 14, reachedOn: '2026-10-20', graceDays: 0 },
    });
  });

  it('records each milestone only once', () => {
    const reached = reachedMilestones(streakOf(consecutive('2026-10-01', 7)));
    expect(unrecordedMilestones(reached, {}).map((m) => m.days)).toEqual([3, 7]);
    const earned = sanitizeEarnedMilestones({ 3: { reachedOn: '2026-10-03', graceDays: 0 } });
    expect(unrecordedMilestones(reached, earned).map((m) => m.days)).toEqual([7]);
    const all = sanitizeEarnedMilestones(Object.fromEntries(reached.map((m) => [m.days, m])));
    expect(unrecordedMilestones(reached, all)).toEqual([]);
  });

  it('announces only milestones reached today or yesterday', () => {
    const recorded = [
      { days: 3, reachedOn: '2026-09-03', graceDays: 0 },
      { days: 7, reachedOn: '2026-10-11', graceDays: 0 },
      { days: 14, reachedOn: '2026-10-12', graceDays: 1 },
    ];
    expect(milestonesToAnnounce(recorded, '2026-10-12').map((m) => m.days)).toEqual([7, 14]);
    expect(milestonesToAnnounce(recorded.slice(0, 1), '2026-10-12')).toEqual([]);
    expect(milestoneAnnouncement(milestonesToAnnounce(recorded, '2026-10-12')))
      .toBe('14-day streak: Fortnight badge earned. Two weeks of showing up. Keep your breaks in the plan.');
    expect(milestoneAnnouncement([])).toBeNull();
  });
});

describe('buildMilestoneView', () => {
  it('shows every milestone locked for users with no history', () => {
    const view = buildMilestoneView({ streak: streakOf([], '2026-10-12') });
    expect(view.history).toEqual([]);
    expect(view.milestones.map((m) => [m.days, m.earned, m.remaining])).toEqual([
      [3, false, 3], [7, false, 7], [14, false, 14], [30, false, 30], [60, false, 60], [100, false, 100],
    ]);
  });

  it('keeps recorded rewards when the loaded history no longer shows them', () => {
    const earned = sanitizeEarnedMilestones({
      3: { reachedOn: '2026-08-03', graceDays: 0 },
      7: { reachedOn: '2026-08-07', graceDays: 1 },
    });
    const view = buildMilestoneView({ streak: streakOf(['2026-10-12']), earned });
    expect(view.history.map((m) => [m.days, m.reachedOn, m.graceDays])).toEqual([
      [3, '2026-08-03', 0],
      [7, '2026-08-07', 1],
    ]);
    expect(view.milestones.find((m) => m.days === 14)).toMatchObject({ earned: false, remaining: 13 });
  });

  it('prefers the stored record over a recomputed date', () => {
    const earned = sanitizeEarnedMilestones({ 3: { reachedOn: '2026-10-02', graceDays: 0 } });
    const view = buildMilestoneView({ streak: streakOf(consecutive('2026-10-01', 3)), earned });
    expect(view.history[0].reachedOn).toBe('2026-10-02');
  });
});

describe('flame accents', () => {
  it('unlocks one accent per earned milestone and falls back to the default', () => {
    const view = buildMilestoneView({ streak: streakOf(consecutive('2026-10-01', 7)) });
    expect(unlockedAccents(view).map((a) => a.id)).toEqual(['classic', 'twilight', 'tide']);
    expect(resolveFlameAccent('tide', view)).toBe('tide');
    expect(resolveFlameAccent('halo', view)).toBe(DEFAULT_FLAME_ACCENT);
    expect(resolveFlameAccent(null, view)).toBe(DEFAULT_FLAME_ACCENT);
    expect(resolveFlameAccent('made-up', view)).toBe(DEFAULT_FLAME_ACCENT);
  });
});
