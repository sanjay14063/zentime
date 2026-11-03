import { describe, expect, it } from 'vitest';
import {
  buildMonthlyFocusSessionCounts,
  buildPomodoroAnalytics,
  shiftMonthKey,
} from './pomodoroAnalytics.js';
import {
  FOCUS_RECORD_EXCLUSION,
  FOCUS_RECORD_TIER,
  classifyFocusSessionRecord,
  isCompletedFocusSession,
  selectFocusSessions,
  summarizeFocusSessions,
} from './focusSessionRecord.js';
import { computeProjectTime } from './focusSessionMetrics.js';
import { computeWeeklyReviewMetrics, resolveWeeklyReviewPeriod } from './weeklyReview.js';
import { calculateExecutionWindowProfiles } from './executionWindowLearning.js';
import { toFirestoreFocusSession } from './focusSessionStore.js';
import {
  DEFAULT_POMODORO_SETTINGS,
  POMODORO_STATUS,
  createIdlePomodoroState,
  endPomodoroSession,
  hydratePomodoroState,
  pausePomodoroSession,
  resumePomodoroSession,
  serializePomodoroState,
  startPomodoroSession,
} from './pomodoroTimer.js';

const MIN = 60_000;

/** Local wall-clock time → ISO string, so fixtures behave the same in every timezone. */
function iso(year, month, day, hour = 12, minute = 0, second = 0, ms = 0) {
  return new Date(year, month - 1, day, hour, minute, second, ms).toISOString();
}

/** Row shape written by the legacy PomodoroContext (addDoc, no sessionId). */
function legacyTimerRow(createdAt, overrides = {}) {
  return {
    id: `auto_${Math.random().toString(36).slice(2, 10)}`,
    userId: 'u1',
    sessionType: 'focus',
    duration: 25,
    completed: true,
    skipped: false,
    createdAt,
    ...overrides,
  };
}

/** Row shape written by the current focusSessionStore (setDoc keyed by sessionId). */
function modernRow(sessionId, completedAt, overrides = {}) {
  const elapsedMs = overrides.elapsedMs ?? 25 * MIN;
  return {
    id: sessionId,
    userId: 'u1',
    sessionId,
    phase: 'focus',
    sessionType: 'focus',
    status: 'completed',
    outcome: 'completed',
    completed: true,
    skipped: false,
    interrupted: false,
    elapsedMs,
    durationMs: elapsedMs,
    configuredDurationMs: 25 * MIN,
    duration: Math.round(elapsedMs / MIN),
    actualDurationMinutes: Math.round(elapsedMs / MIN),
    completedAt,
    createdAt: completedAt,
    ...overrides,
  };
}

const NOW = new Date(2026, 9, 14, 18, 0); // Wed 14 Oct 2026, local

describe('characterization: duplicate and legacy records', () => {
  it('collapses legacy rows re-written on reload (same createdAt, no sessionId)', () => {
    const createdAt = iso(2026, 10, 14, 9, 25, 3, 417);
    const stats = buildPomodoroAnalytics([
      legacyTimerRow(createdAt),
      legacyTimerRow(createdAt),
      legacyTimerRow(createdAt, { duration: 50 }),
    ], NOW);

    expect(stats.totalFocus).toBe(1);
    expect(stats.totalMinutes).toBe(25);
  });

  it('keeps distinct legacy sessions that share duration and task but not a timestamp', () => {
    const stats = buildPomodoroAnalytics([
      legacyTimerRow(iso(2026, 10, 14, 9, 25), { taskId: 't1' }),
      legacyTimerRow(iso(2026, 10, 14, 10, 0), { taskId: 't1' }),
    ], NOW);

    expect(stats.totalFocus).toBe(2);
    expect(stats.totalMinutes).toBe(50);
  });

  it('counts the same sessionId once even when it appears in two documents', () => {
    const completedAt = iso(2026, 10, 14, 11, 0);
    const stats = buildPomodoroAnalytics([
      modernRow('pomo_1', completedAt),
      { ...modernRow('pomo_1', completedAt), id: 'other-doc-id' },
    ], NOW);

    expect(stats.totalFocus).toBe(1);
    expect(stats.totalMinutes).toBe(25);
  });

  it('does not double count a live outcome that is already stored', () => {
    const stored = modernRow('pomo_live', iso(2026, 10, 14, 11, 0));
    const live = {
      sessionId: 'pomo_live',
      phase: 'focus',
      outcome: 'completed',
      status: 'completed',
      elapsedMs: 25 * MIN,
      completedAt: new Date(stored.completedAt).getTime(),
    };

    const summary = summarizeFocusSessions([stored], NOW, live);
    expect(summary.completedToday).toBe(1);
    expect(summary.focusedMinutesToday).toBe(25);
  });

  it('does not let project time double count reload duplicates', () => {
    const createdAt = iso(2026, 10, 14, 9, 25);
    const rows = computeProjectTime(
      [
        legacyTimerRow(createdAt, { taskId: 't1' }),
        legacyTimerRow(createdAt, { taskId: 't1' }),
      ],
      [{ id: 't1', projectId: 'p1' }],
      new Map([['p1', { name: 'Thesis' }]]),
    );

    expect(rows).toEqual([{ id: 'p1', name: 'Thesis', minutes: 25 }]);
  });

  it('does not let reload duplicates inflate execution-window learning', () => {
    const createdAt = new Date(2026, 8, 2, 15, 10).toISOString();
    const profiles = calculateExecutionWindowProfiles({
      tasks: [{ id: 't1', estimatedDuration: 25 }],
      pomodoroSessions: [
        legacyTimerRow(createdAt, { taskId: 't1' }),
        legacyTimerRow(createdAt, { taskId: 't1' }),
        legacyTimerRow(createdAt, { taskId: 't1' }),
      ],
    });

    const sampleSizes = profiles.map((profile) => profile.sampleSize);
    expect(sampleSizes).toEqual([1]);
  });
});

describe('characterization: eligibility', () => {
  it('counts a modern completed focus session', () => {
    const stats = buildPomodoroAnalytics([modernRow('pomo_ok', iso(2026, 10, 14, 10, 0))], NOW);
    expect(stats.today).toBe(1);
    expect(stats.todayMinutes).toBe(25);
  });

  it('excludes interrupted, skipped, and break records', () => {
    const at = iso(2026, 10, 14, 10, 0);
    const stats = buildPomodoroAnalytics([
      modernRow('pomo_int', at, {
        status: 'interrupted', outcome: 'interrupted', completed: false, skipped: true, interrupted: true, elapsedMs: 9 * MIN,
      }),
      legacyTimerRow(iso(2026, 10, 14, 10, 30), { completed: false, skipped: true }),
      modernRow('pomo_break', iso(2026, 10, 14, 11, 0), { phase: 'shortBreak', sessionType: 'shortBreak', elapsedMs: 5 * MIN }),
      legacyTimerRow(iso(2026, 10, 14, 11, 30), { sessionType: 'longBreak', duration: 15 }),
    ], NOW);

    expect(stats.totalFocus).toBe(0);
    expect(stats.totalMinutes).toBe(0);
  });

  it('does not count records just because completed !== false', () => {
    expect(isCompletedFocusSession({ createdAt: iso(2026, 10, 14), duration: 25 })).toBe(false);
    expect(isCompletedFocusSession({ sessionType: 'focus', createdAt: iso(2026, 10, 14), duration: 25 })).toBe(false);
    expect(isCompletedFocusSession({ completed: true, createdAt: iso(2026, 10, 14), duration: 25 })).toBe(false);
  });

  it('excludes legacy FocusMode rows that never recorded a phase (wall-clock durations)', () => {
    const stats = buildPomodoroAnalytics([{
      userId: 'u1',
      taskId: 't1',
      duration: 140,
      actualDurationMinutes: 140,
      completed: true,
      interrupted: false,
      createdAt: iso(2026, 10, 14, 9, 0),
    }], NOW);

    expect(stats.totalFocus).toBe(0);
    expect(stats.totalMinutes).toBe(0);
  });

  it('excludes missing or malformed durations and timestamps instead of counting them', () => {
    const stats = buildPomodoroAnalytics([
      legacyTimerRow(iso(2026, 10, 14, 8, 0), { duration: undefined }),
      legacyTimerRow(iso(2026, 10, 14, 8, 30), { duration: 'abc' }),
      legacyTimerRow(iso(2026, 10, 14, 9, 0), { duration: -5 }),
      legacyTimerRow(iso(2026, 10, 14, 9, 30), { duration: 99_999 }),
      legacyTimerRow('not-a-date'),
      legacyTimerRow(undefined),
    ], NOW);

    expect(stats.totalFocus).toBe(0);
    expect(stats.totalMinutes).toBe(0);
  });

  it('uses actual elapsed time, not the configured length', () => {
    const at = iso(2026, 10, 14, 10, 0);
    const row = modernRow('pomo_short', at, { elapsedMs: 18.5 * MIN, duration: 25, configuredDurationMs: 25 * MIN });
    const stats = buildPomodoroAnalytics([row], NOW);
    expect(stats.totalMinutes).toBeCloseTo(18.5, 5);

    const { weekStart, weekEnd } = resolveWeeklyReviewPeriod(NOW);
    const review = computeWeeklyReviewMetrics({ sessions: [row], weekStart, weekEnd, now: NOW });
    expect(review.deepWorkMinutes).toBe(19);
  });
});

describe('characterization: weekly review', () => {
  it('never counts breaks as focus sessions or deep work', () => {
    const { weekStart, weekEnd } = resolveWeeklyReviewPeriod(NOW);
    const review = computeWeeklyReviewMetrics({
      sessions: [
        modernRow('pomo_a', iso(2026, 10, 13, 10, 0)),
        modernRow('pomo_b', iso(2026, 10, 13, 10, 30), { phase: 'shortBreak', sessionType: 'shortBreak', elapsedMs: 5 * MIN }),
        legacyTimerRow(iso(2026, 10, 13, 11, 0), { sessionType: 'longBreak', duration: 15 }),
      ],
      weekStart,
      weekEnd,
      now: NOW,
    });

    expect(review.deepWorkMinutes).toBe(25);
    expect(review.weekSessionCount).toBe(1);
    expect(review.sessionSuccessRate).toBe(100);
  });

  it('agrees with Insights on this week’s focus minutes', () => {
    const sessions = [
      modernRow('pomo_a', iso(2026, 10, 12, 9, 0)),
      legacyTimerRow(iso(2026, 10, 13, 9, 0)),
      legacyTimerRow(iso(2026, 10, 13, 9, 0)),
      modernRow('pomo_b', iso(2026, 10, 14, 9, 0), { phase: 'shortBreak', sessionType: 'shortBreak', elapsedMs: 5 * MIN }),
    ];
    const { weekStart, weekEnd } = resolveWeeklyReviewPeriod(NOW);
    const review = computeWeeklyReviewMetrics({ sessions, weekStart, weekEnd, now: NOW });
    const stats = buildPomodoroAnalytics(sessions, NOW);

    expect(stats.weekMinutes).toBe(50);
    expect(review.deepWorkMinutes).toBe(stats.weekMinutes);
  });
});

describe('characterization: calendar boundaries', () => {
  it('uses a Monday-start week everywhere', () => {
    const sunday = new Date(2026, 9, 18, 20, 0);
    const sessions = [
      modernRow('pomo_prev_sun', iso(2026, 10, 11, 10, 0)),
      modernRow('pomo_mon', iso(2026, 10, 12, 10, 0)),
      modernRow('pomo_sun', iso(2026, 10, 18, 10, 0)),
    ];

    expect(buildPomodoroAnalytics(sessions, sunday).week).toBe(2);
    expect(summarizeFocusSessions(sessions, sunday).completedThisWeek).toBe(2);

    const monday = new Date(2026, 9, 12, 8, 0);
    expect(buildPomodoroAnalytics(sessions, monday).week).toBe(1);
    expect(summarizeFocusSessions(sessions, monday).completedThisWeek).toBe(1);
  });

  it('aggregates by calendar month, including month and year edges', () => {
    const sessions = [
      modernRow('pomo_sep30', iso(2026, 9, 30, 23, 30)),
      modernRow('pomo_oct1', iso(2026, 10, 1, 0, 5)),
      modernRow('pomo_oct31', iso(2026, 10, 31, 23, 59)),
      modernRow('pomo_nov1', iso(2026, 11, 1, 0, 1)),
    ];
    expect(buildPomodoroAnalytics(sessions, new Date(2026, 9, 31, 23, 59, 30)).month).toBe(2);

    const january = buildPomodoroAnalytics([
      modernRow('pomo_dec31', iso(2026, 12, 31, 23, 50)),
      modernRow('pomo_jan1', iso(2027, 1, 1, 0, 10)),
    ], new Date(2027, 0, 1, 12, 0));
    expect(january.month).toBe(1);
  });

  it('attributes a session that crosses midnight to the day it completed', () => {
    const row = modernRow('pomo_midnight', iso(2026, 10, 14, 0, 15), {
      startedAt: iso(2026, 10, 13, 23, 50),
    });
    const stats = buildPomodoroAnalytics([row], NOW);
    expect(stats.today).toBe(1);
    expect(stats.dailyCounts.find((day) => day.date === '2026-10-13')?.count).toBe(0);
  });
});

describe('characterization: completion timestamps after the app was closed', () => {
  const settings = { ...DEFAULT_POMODORO_SETTINGS, autoStartBreaks: false };

  it('stamps the scheduled end, not the reopen time', () => {
    const startedAt = new Date(2026, 9, 13, 23, 40).getTime();
    const reopenedAt = new Date(2026, 9, 14, 9, 0).getTime();
    const running = startPomodoroSession(createIdlePomodoroState(settings), { now: startedAt });

    const restored = hydratePomodoroState(serializePomodoroState(running), reopenedAt);
    const outcome = restored.lastCompletedSession;

    expect(outcome?.outcome).toBe('completed');
    expect(outcome?.completedAt).toBe(startedAt + 25 * MIN);
    expect(toFirestoreFocusSession('u1', outcome).localDateKey).toBe('2026-10-14');
  });

  it('accounts for pauses when reconstructing the scheduled end', () => {
    const t0 = new Date(2026, 9, 14, 9, 0).getTime();
    let state = startPomodoroSession(createIdlePomodoroState(settings), { now: t0 });
    state = pausePomodoroSession(state, { now: t0 + 10 * MIN });
    state = resumePomodoroSession(state, { now: t0 + 30 * MIN });

    const restored = hydratePomodoroState(serializePomodoroState(state), t0 + 5 * 60 * MIN);
    expect(restored.lastCompletedSession?.completedAt).toBe(t0 + 45 * MIN);
    expect(restored.lastCompletedSession?.elapsedMs).toBe(25 * MIN);
  });

  it('does not invent a completion time when a running session has no start time', () => {
    const t0 = new Date(2026, 9, 14, 9, 0).getTime();
    const running = startPomodoroSession(createIdlePomodoroState(settings), { now: t0 });
    const corrupted = { ...serializePomodoroState(running), startedAt: null, sessionStartedAt: null, accumulatedElapsedMs: 25 * MIN };

    const outcome = hydratePomodoroState(corrupted, t0 + 3 * 60 * MIN).lastCompletedSession;
    expect(outcome?.outcome).toBe('completed');
    expect(outcome?.completedAt).toBeNull();
    expect(outcome?.completionTimeKnown).toBe(false);

    const payload = toFirestoreFocusSession('u1', outcome);
    expect(payload.completedAt).toBeNull();
    expect(payload.localDateKey).toBeNull();
    expect(payload.completionTimeKnown).toBe(false);
    expect(classifyFocusSessionRecord(payload).reason).toBe(FOCUS_RECORD_EXCLUSION.UNKNOWN_COMPLETION_TIME);
  });

  it('keeps a session that has not reached its end running on reopen', () => {
    const t0 = new Date(2026, 9, 14, 9, 0).getTime();
    const running = startPomodoroSession(createIdlePomodoroState(settings), { now: t0 });
    const restored = hydratePomodoroState(serializePomodoroState(running), t0 + 10 * MIN);
    expect(restored.status).toBe(POMODORO_STATUS.RUNNING);
    expect(restored.lastCompletedSession).toBeNull();
  });

  it('stamps interrupted sessions with the time the user ended them', () => {
    const t0 = new Date(2026, 9, 14, 9, 0).getTime();
    const running = startPomodoroSession(createIdlePomodoroState(settings), { now: t0 });
    const ended = endPomodoroSession(running, { now: t0 + 10 * MIN }).lastCompletedSession;

    expect(ended?.outcome).toBe('interrupted');
    expect(ended?.completedAt).toBe(t0 + 10 * MIN);
    expect(ended?.elapsedMs).toBe(10 * MIN);
    expect(classifyFocusSessionRecord(toFirestoreFocusSession('u1', ended)).countable).toBe(false);
  });

  it('leaves a paused session paused instead of completing it on reopen', () => {
    const t0 = new Date(2026, 9, 14, 9, 0).getTime();
    let state = startPomodoroSession(createIdlePomodoroState(settings), { now: t0 });
    state = pausePomodoroSession(state, { now: t0 + 10 * MIN });

    const restored = hydratePomodoroState(serializePomodoroState(state), t0 + 5 * 60 * MIN);
    expect(restored.status).toBe(POMODORO_STATUS.PAUSED);
    expect(restored.lastCompletedSession).toBeNull();
  });
});

describe('canonical selection', () => {
  it('classifies tiers and exclusion reasons', () => {
    const at = iso(2026, 10, 14, 10, 0);
    expect(classifyFocusSessionRecord(modernRow('pomo_v', at)).tier).toBe(FOCUS_RECORD_TIER.VERIFIED);
    expect(classifyFocusSessionRecord(legacyTimerRow(at)).tier).toBe(FOCUS_RECORD_TIER.LEGACY);
    expect(classifyFocusSessionRecord(legacyTimerRow(at, { sessionType: 'shortBreak' })).reason)
      .toBe(FOCUS_RECORD_EXCLUSION.BREAK);
    expect(classifyFocusSessionRecord({ completed: true, duration: 25, createdAt: at }).reason)
      .toBe(FOCUS_RECORD_EXCLUSION.UNKNOWN_PHASE);
    expect(classifyFocusSessionRecord({ sessionType: 'focus', duration: 25, createdAt: at }).reason)
      .toBe(FOCUS_RECORD_EXCLUSION.UNKNOWN_COMPLETION);
    expect(classifyFocusSessionRecord(legacyTimerRow(undefined)).reason)
      .toBe(FOCUS_RECORD_EXCLUSION.MISSING_TIMESTAMP);
    expect(classifyFocusSessionRecord(modernRow('pomo_bad', at, { elapsedMs: 9 * 60 * MIN })).reason)
      .toBe(FOCUS_RECORD_EXCLUSION.INVALID_DURATION);
  });

  it('does not fall back to configured length when elapsed time is invalid', () => {
    const at = iso(2026, 10, 14, 10, 0);
    const entry = classifyFocusSessionRecord(modernRow('pomo_zero', at, { elapsedMs: 0, duration: 25 }));
    expect(entry.countable).toBe(false);
    expect(entry.reason).toBe(FOCUS_RECORD_EXCLUSION.INVALID_DURATION);
  });

  it('prefers a verified record over a legacy copy with the same sessionId', () => {
    const at = iso(2026, 10, 14, 10, 0);
    const selection = selectFocusSessions([
      { sessionId: 'pomo_x', sessionType: 'focus', completed: true, duration: 25, createdAt: at },
      modernRow('pomo_x', at, { elapsedMs: 24 * MIN }),
    ]);
    expect(selection.sessions).toHaveLength(1);
    expect(selection.sessions[0].tier).toBe(FOCUS_RECORD_TIER.VERIFIED);
    expect(selection.sessions[0].minutes).toBe(24);
    expect(selection.duplicateCount).toBe(1);
  });

  it('reports verified, legacy, duplicate, and unverifiable totals separately', () => {
    const dup = iso(2026, 10, 2, 9, 0);
    const selection = selectFocusSessions([
      modernRow('pomo_1', iso(2026, 10, 1, 9, 0), { elapsedMs: 30 * MIN }),
      legacyTimerRow(dup),
      legacyTimerRow(dup),
      { completed: true, duration: 140, taskId: 't1', createdAt: iso(2026, 10, 4, 9, 0) },
      legacyTimerRow(iso(2026, 10, 3, 9, 0), { completed: false, skipped: true }),
    ]);

    expect(selection.verifiedCount).toBe(1);
    expect(selection.verifiedMinutes).toBe(30);
    expect(selection.legacyCount).toBe(1);
    expect(selection.legacyMinutes).toBe(25);
    expect(selection.duplicateCount).toBe(1);
    expect(selection.unverifiableCount).toBe(1);
    expect(selection.interrupted).toHaveLength(1);
  });

  it('dedupes repeated interrupted legacy rows when computing success rate', () => {
    const skippedAt = iso(2026, 10, 13, 11, 0);
    const { weekStart, weekEnd } = resolveWeeklyReviewPeriod(NOW);
    const review = computeWeeklyReviewMetrics({
      sessions: [
        modernRow('pomo_a', iso(2026, 10, 13, 10, 0)),
        legacyTimerRow(skippedAt, { completed: false, skipped: true }),
        legacyTimerRow(skippedAt, { completed: false, skipped: true }),
      ],
      weekStart,
      weekEnd,
      now: NOW,
    });

    expect(review.weekSessionCount).toBe(2);
    expect(review.sessionSuccessRate).toBe(50);
  });
});

describe('monthly completed focus sessions', () => {
  it('zero-fills every day of the month', () => {
    const entries = buildPomodoroAnalytics([
      modernRow('pomo_a', iso(2026, 2, 3, 10, 0)),
      modernRow('pomo_b', iso(2026, 2, 3, 11, 0)),
      modernRow('pomo_c', iso(2026, 2, 28, 22, 0)),
      modernRow('pomo_d', iso(2026, 3, 1, 9, 0)),
    ], new Date(2026, 2, 15)).entries;

    const february = buildMonthlyFocusSessionCounts(entries, '2026-02');
    expect(february.days).toHaveLength(28);
    expect(february.days[2]).toMatchObject({ dateKey: '2026-02-03', count: 2, minutes: 50 });
    expect(february.days[27].count).toBe(1);
    expect(february.days.filter((day) => day.count === 0)).toHaveLength(26);
    expect(february.totalSessions).toBe(3);
    expect(february.maxCount).toBe(2);
    expect(february.label).toBe('February 2026');
  });

  it('handles leap years and empty months', () => {
    expect(buildMonthlyFocusSessionCounts([], '2028-02').days).toHaveLength(29);
    const empty = buildMonthlyFocusSessionCounts([], '2026-04');
    expect(empty.days).toHaveLength(30);
    expect(empty.totalSessions).toBe(0);
    expect(empty.maxCount).toBe(0);
  });

  it('navigates across year boundaries', () => {
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
    expect(shiftMonthKey('2027-01', -1)).toBe('2026-12');
    expect(shiftMonthKey('2026-10', -10)).toBe('2025-12');
  });

  it('sums to the same total as the month card', () => {
    const now = new Date(2026, 9, 31, 23, 59, 30);
    const stats = buildPomodoroAnalytics([
      modernRow('pomo_a', iso(2026, 10, 1, 10, 0)),
      legacyTimerRow(iso(2026, 10, 9, 10, 0)),
      legacyTimerRow(iso(2026, 10, 9, 10, 0)),
      modernRow('pomo_b', iso(2026, 10, 31, 8, 0), { phase: 'shortBreak', sessionType: 'shortBreak', elapsedMs: 5 * MIN }),
    ], now);
    const month = buildMonthlyFocusSessionCounts(stats.entries, '2026-10');
    expect(month.totalSessions).toBe(stats.month);
    expect(month.totalMinutes).toBe(stats.monthMinutes);
  });
});

describe('characterization: lifetime agreement', () => {
  it('reports the same lifetime sessions and minutes from every summary', () => {
    const dup = iso(2026, 10, 2, 9, 0);
    const sessions = [
      modernRow('pomo_1', iso(2026, 10, 1, 9, 0), { elapsedMs: 30 * MIN }),
      legacyTimerRow(dup),
      legacyTimerRow(dup),
      legacyTimerRow(iso(2026, 10, 3, 9, 0), { completed: false, skipped: true }),
      { completed: true, duration: 25, createdAt: iso(2026, 10, 4, 9, 0) },
      modernRow('pomo_break', iso(2026, 10, 5, 9, 0), { phase: 'shortBreak', sessionType: 'shortBreak', elapsedMs: 5 * MIN }),
    ];

    const stats = buildPomodoroAnalytics(sessions, NOW);
    const summary = summarizeFocusSessions(sessions, NOW);

    expect(stats.totalFocus).toBe(2);
    expect(stats.totalMinutes).toBe(55);
    expect(summary.completedAllTime).toBe(stats.totalFocus);
    expect(summary.focusedMinutesAllTime).toBe(stats.totalMinutes);
  });
});
