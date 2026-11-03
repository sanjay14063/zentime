import { describe, expect, it, vi } from 'vitest';
import {
  applyPomodoroSettings,
  completePomodoroSession,
  computeElapsedMs,
  computeProgress,
  computeProgressPercent,
  computeRemainingMs,
  computeRemainingSeconds,
  createIdlePomodoroState,
  DEFAULT_POMODORO_SETTINGS,
  hydratePomodoroState,
  pausePomodoroSession,
  POMODORO_PHASE,
  POMODORO_STATUS,
  reducePomodoroState,
  resetPomodoroSession,
  resumePomodoroSession,
  serializePomodoroState,
  skipPomodoroSession,
  skipPomodoroBreak,
  startPomodoroSession,
  describePomodoroCycle,
} from './pomodoroTimer';

const FOCUS_MS = 25 * 60 * 1000;

describe('pomodoroTimer', () => {
  it('starts idle with zero progress', () => {
    const state = createIdlePomodoroState();
    expect(state.status).toBe(POMODORO_STATUS.IDLE);
    expect(state.phase).toBe(POMODORO_PHASE.FOCUS);
    expect(state.associatedTaskId).toBeNull();
    expect(computeElapsedMs(state, 0)).toBe(0);
    expect(computeProgress(state, 0)).toBe(0);
    expect(computeProgressPercent(state, 0)).toBe(0);
    expect(computeRemainingSeconds(state, 0)).toBe(25 * 60);
  });

  it('starts a session by snapshotting duration and timestamps', () => {
    const idle = createIdlePomodoroState();
    const started = startPomodoroSession(idle, { now: 1_000, associatedTaskId: null });
    expect(started.status).toBe(POMODORO_STATUS.RUNNING);
    expect(started.startedAt).toBe(1_000);
    expect(started.activeSessionDurationMs).toBe(FOCUS_MS);
    expect(started.sessionId).toBeTruthy();
    expect(computeProgressPercent(started, 1_000)).toBe(0);
  });

  it('calculates progress and remaining from timestamps, not ticks', () => {
    const started = startPomodoroSession(createIdlePomodoroState(), { now: 0 });
    const atFiveMin = 5 * 60 * 1000;
    expect(computeElapsedMs(started, atFiveMin)).toBe(atFiveMin);
    expect(computeProgress(started, atFiveMin)).toBeCloseTo(0.2);
    expect(computeProgressPercent(started, atFiveMin)).toBe(20);
    expect(computeRemainingMs(started, atFiveMin)).toBe(20 * 60 * 1000);
  });

  it('pauses without resetting elapsed time', () => {
    const started = startPomodoroSession(createIdlePomodoroState(), { now: 0 });
    const paused = pausePomodoroSession(started, { now: 10 * 60 * 1000 });
    expect(paused.status).toBe(POMODORO_STATUS.PAUSED);
    expect(paused.startedAt).toBeNull();
    expect(paused.accumulatedElapsedMs).toBe(10 * 60 * 1000);
    expect(paused.activeSessionDurationMs).toBe(FOCUS_MS);
    expect(computeRemainingSeconds(paused, 99_999_999)).toBe(15 * 60);
    expect(computeProgressPercent(paused, 99_999_999)).toBe(40);
  });

  it('resumes from the paused elapsed time', () => {
    const started = startPomodoroSession(createIdlePomodoroState(), { now: 0 });
    const paused = pausePomodoroSession(started, { now: 10 * 60 * 1000 });
    const resumed = resumePomodoroSession(paused, { now: 20 * 60 * 1000 });
    expect(resumed.status).toBe(POMODORO_STATUS.RUNNING);
    expect(resumed.startedAt).toBe(20 * 60 * 1000);
    expect(resumed.sessionId).toBe(started.sessionId);
    expect(computeRemainingMs(resumed, 20 * 60 * 1000)).toBe(15 * 60 * 1000);
    expect(computeRemainingMs(resumed, 22 * 60 * 1000)).toBe(13 * 60 * 1000);
  });

  it('treats start() while paused as resume, not a new session', () => {
    const started = startPomodoroSession(createIdlePomodoroState(), { now: 0 });
    const paused = pausePomodoroSession(started, { now: 2 * 60 * 1000 });
    const resumed = startPomodoroSession(paused, { now: 3 * 60 * 1000 });
    expect(resumed.sessionId).toBe(started.sessionId);
    expect(resumed.accumulatedElapsedMs).toBe(2 * 60 * 1000);
  });

  it('reset returns to idle using current default duration', () => {
    const started = startPomodoroSession(createIdlePomodoroState(), { now: 0 });
    const paused = pausePomodoroSession(started, { now: 4 * 60 * 1000 });
    const withNewSettings = applyPomodoroSettings(paused, { focusDuration: 45 * 60 });
    const reset = resetPomodoroSession(withNewSettings, { now: 4 * 60 * 1000 });
    expect(reset.status).toBe(POMODORO_STATUS.IDLE);
    expect(reset.accumulatedElapsedMs).toBe(0);
    expect(reset.startedAt).toBeNull();
    expect(reset.activeSessionDurationMs).toBe(45 * 60 * 1000);
    expect(reset.lastCompletedSession?.outcome).toBe('interrupted');
    expect(reset.lastCompletedSession?.elapsedMs).toBe(4 * 60 * 1000);
    expect(reset.sessionCount).toBe(0);
  });

  it('does not mutate an active session when default settings change', () => {
    const started = startPomodoroSession(createIdlePomodoroState(), { now: 0 });
    const paused = pausePomodoroSession(started, { now: 10 * 60 * 1000 });
    const updated = applyPomodoroSettings(paused, { focusDuration: 45 * 60 });
    expect(updated.activeSessionDurationMs).toBe(FOCUS_MS);
    expect(updated.settings.focusDuration).toBe(45 * 60);
    expect(computeRemainingMs(updated, 0)).toBe(15 * 60 * 1000);

    const next = startPomodoroSession(resetPomodoroSession(updated), { now: 50 });
    expect(next.activeSessionDurationMs).toBe(45 * 60 * 1000);
  });

  it('changing break defaults does not alter a running break', () => {
    let state = createIdlePomodoroState({
      ...DEFAULT_POMODORO_SETTINGS,
      autoStartBreaks: false,
    });
    state = startPomodoroSession(state, { now: 0, phase: POMODORO_PHASE.SHORT_BREAK });
    expect(state.activeSessionDurationMs).toBe(5 * 60 * 1000);
    state = applyPomodoroSettings(state, { shortBreakDuration: 10 * 60 });
    expect(state.phase).toBe(POMODORO_PHASE.SHORT_BREAK);
    expect(state.activeSessionDurationMs).toBe(5 * 60 * 1000);
    expect(state.settings.shortBreakDuration).toBe(10 * 60);
  });

  it('completes at zero without negative remaining time', () => {
    const started = startPomodoroSession(createIdlePomodoroState(), { now: 0 });
    const done = completePomodoroSession(started, { now: FOCUS_MS });
    expect(computeRemainingMs(started, FOCUS_MS)).toBe(0);
    expect(computeRemainingMs(started, FOCUS_MS + 5000)).toBe(0);
    expect(computeProgressPercent({ ...started, status: POMODORO_STATUS.COMPLETED }, FOCUS_MS)).toBe(100);
    expect(done.status).toBe(POMODORO_STATUS.IDLE);
    expect(done.phase).toBe(POMODORO_PHASE.SHORT_BREAK);
    expect(done.startedAt).toBeNull();
    expect(done.lastCompletedSession.sessionId).toBe(started.sessionId);
    expect(done.lastCompletedSession.elapsedMs).toBe(FOCUS_MS);
    expect(done.lastCompletedSession.outcome).toBe('completed');
  });

  it('does not auto-start the next session unless configured', () => {
    const started = startPomodoroSession(createIdlePomodoroState({
      ...DEFAULT_POMODORO_SETTINGS,
      autoStartBreaks: false,
    }), { now: 0 });
    const done = completePomodoroSession(started, { now: FOCUS_MS });
    expect(done.status).toBe(POMODORO_STATUS.IDLE);
    expect(done.phase).toBe(POMODORO_PHASE.SHORT_BREAK);
  });

  it('auto-starts a break only when that setting is on', () => {
    const started = startPomodoroSession(createIdlePomodoroState({
      ...DEFAULT_POMODORO_SETTINGS,
      autoStartBreaks: true,
    }), { now: 0 });
    const done = completePomodoroSession(started, { now: FOCUS_MS });
    expect(done.status).toBe(POMODORO_STATUS.RUNNING);
    expect(done.phase).toBe(POMODORO_PHASE.SHORT_BREAK);
    expect(done.activeSessionDurationMs).toBe(5 * 60 * 1000);
    expect(done.sessionId).not.toBe(started.sessionId);
  });

  it('supports standalone sessions and optional task ids', () => {
    const standalone = startPomodoroSession(createIdlePomodoroState(), {
      now: 1,
      associatedTaskId: null,
    });
    expect(standalone.associatedTaskId).toBeNull();
    const associated = startPomodoroSession(createIdlePomodoroState(), {
      now: 1,
      associatedTaskId: 'task-1',
    });
    expect(associated.associatedTaskId).toBe('task-1');
  });

  it('survives serialize/hydrate without resetting a running session', () => {
    const started = startPomodoroSession(createIdlePomodoroState(), { now: 1_000 });
    const serialized = serializePomodoroState(started);
    const restored = hydratePomodoroState(JSON.parse(JSON.stringify(serialized)), 1_000 + 30_000);
    expect(restored.status).toBe(POMODORO_STATUS.RUNNING);
    expect(restored.sessionId).toBe(started.sessionId);
    expect(restored.activeSessionDurationMs).toBe(FOCUS_MS);
    expect(computeRemainingMs(restored, 1_000 + 30_000)).toBe(FOCUS_MS - 30_000);
    expect(computeProgressPercent(restored, 1_000 + 30_000)).toBe(2);
  });

  it('does not auto-start merely because idle state is hydrated', () => {
    const restored = hydratePomodoroState(serializePomodoroState(createIdlePomodoroState()), Date.now());
    expect(restored.status).toBe(POMODORO_STATUS.IDLE);
    expect(restored.startedAt).toBeNull();
  });

  it('completes a session that finished while unmounted', () => {
    const started = startPomodoroSession(createIdlePomodoroState({
      ...DEFAULT_POMODORO_SETTINGS,
      autoStartBreaks: false,
    }), { now: 0 });
    const restored = hydratePomodoroState(serializePomodoroState(started), FOCUS_MS + 2_000);
    expect(restored.status).toBe(POMODORO_STATUS.IDLE);
    expect(restored.phase).toBe(POMODORO_PHASE.SHORT_BREAK);
    expect(restored.lastCompletedSession?.sessionType).toBe(POMODORO_PHASE.FOCUS);
  });

  it('keeps timestamp accuracy after delayed updates', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    let state = startPomodoroSession(createIdlePomodoroState(), { now: Date.now() });
    vi.setSystemTime(12.5 * 60 * 1000);
    expect(computeProgressPercent(state, Date.now())).toBe(50);
    vi.setSystemTime(20 * 60 * 1000);
    expect(computeProgressPercent(state, Date.now())).toBe(80);
    vi.useRealTimers();
  });

  it('does not complete before the configured duration, including pause and resume', () => {
    let state = startPomodoroSession(createIdlePomodoroState(), { now: 0 });
    state = pausePomodoroSession(state, { now: 10 * 60 * 1000 });
    const ignored = completePomodoroSession(state, { now: 10 * 60 * 1000 });
    expect(ignored.status).toBe(POMODORO_STATUS.PAUSED);
    expect(ignored.lastCompletedSession).toBeNull();
    state = resumePomodoroSession(ignored, { now: 20 * 60 * 1000 });
    expect(state.sessionId).toBe(ignored.sessionId);
    const stillEarly = completePomodoroSession(state, { now: 20 * 60 * 1000 + 15 * 60 * 1000 - 1000 });
    expect(stillEarly.status).toBe(POMODORO_STATUS.RUNNING);
    const done = completePomodoroSession(state, { now: 20 * 60 * 1000 + 15 * 60 * 1000 });
    expect(done.lastCompletedSession?.outcome).toBe('completed');
    expect(done.sessionCount).toBe(1);
  });

  it('does not treat skip or reset as a completed pomodoro', () => {
    const started = startPomodoroSession(createIdlePomodoroState(), { now: 0 });
    const skipped = skipPomodoroSession(started, { now: 5 * 60 * 1000 });
    expect(skipped.lastCompletedSession?.outcome).toBe('interrupted');
    expect(skipped.sessionCount).toBe(0);
  });

  it('describes how many focus sessions remain until the long break', () => {
    const settings = { ...DEFAULT_POMODORO_SETTINGS, longBreakInterval: 4 };

    expect(describePomodoroCycle({ sessionCount: 0, phase: POMODORO_PHASE.FOCUS }, settings)).toMatchObject({
      currentFocusIndex: 1,
      remainingAfterCurrent: 3,
      tertiary: 'This cycle 1 of 4 · 3 until long break',
    });
    expect(describePomodoroCycle({ sessionCount: 1, phase: POMODORO_PHASE.FOCUS }, settings)).toMatchObject({
      currentFocusIndex: 2,
      remainingAfterCurrent: 2,
      tertiary: 'This cycle 2 of 4 · 2 until long break',
    });
    expect(describePomodoroCycle({ sessionCount: 3, phase: POMODORO_PHASE.FOCUS }, settings)).toMatchObject({
      currentFocusIndex: 4,
      remainingAfterCurrent: 0,
      tertiary: 'This cycle 4 of 4 · long break after this',
    });
    expect(describePomodoroCycle({ sessionCount: 1, phase: POMODORO_PHASE.SHORT_BREAK }, settings)).toMatchObject({
      nextFocusIndex: 2,
      remainingFocusUntilLongBreak: 3,
      tertiary: 'Next: Focus session 2 of 4 · 3 until long break',
    });
    expect(describePomodoroCycle({ sessionCount: 4, phase: POMODORO_PHASE.LONG_BREAK }, settings)).toMatchObject({
      remainingFocusUntilLongBreak: 0,
      nextFocusIndex: 1,
      tertiary: 'Next: Focus session 1 of 4',
    });
    expect(describePomodoroCycle({ sessionCount: 4, phase: POMODORO_PHASE.FOCUS }, settings)).toMatchObject({
      currentFocusIndex: 1,
      remainingAfterCurrent: 3,
    });
  });

  it('skips a break without counting a focus session', () => {
    let state = startPomodoroSession(createIdlePomodoroState({
      ...DEFAULT_POMODORO_SETTINGS,
      autoStartBreaks: false,
      autoStartPomodoros: false,
    }), { now: 0 });
    state = completePomodoroSession(state, { now: FOCUS_MS });
    expect(state.phase).toBe(POMODORO_PHASE.SHORT_BREAK);
    expect(state.sessionCount).toBe(1);
    expect(state.status).toBe(POMODORO_STATUS.IDLE);

    const skippedIdle = skipPomodoroBreak(state, { now: FOCUS_MS + 1 });
    expect(skippedIdle.phase).toBe(POMODORO_PHASE.FOCUS);
    expect(skippedIdle.sessionCount).toBe(1);
    expect(skippedIdle.status).toBe(POMODORO_STATUS.IDLE);
    expect(skippedIdle.lastCompletedSession?.phase).toBe(POMODORO_PHASE.FOCUS);
    expect(skippedIdle.lastCompletedSession?.outcome).toBe('completed');

    state = startPomodoroSession(createIdlePomodoroState({
      ...DEFAULT_POMODORO_SETTINGS,
      autoStartBreaks: true,
    }), { now: 0 });
    state = completePomodoroSession(state, { now: FOCUS_MS });
    expect(state.phase).toBe(POMODORO_PHASE.SHORT_BREAK);
    expect(state.status).toBe(POMODORO_STATUS.RUNNING);
    const skippedRunning = skipPomodoroBreak(state, { now: FOCUS_MS + 30_000 });
    expect(skippedRunning.phase).toBe(POMODORO_PHASE.FOCUS);
    expect(skippedRunning.sessionCount).toBe(1);
    expect(skippedRunning.lastCompletedSession?.phase).toBe(POMODORO_PHASE.SHORT_BREAK);
    expect(skippedRunning.lastCompletedSession?.skipped).toBe(true);
    expect(skippedRunning.lastCompletedSession?.outcome).toBe('interrupted');
  });

  it('does not skip an active focus session via skipPomodoroBreak', () => {
    const started = startPomodoroSession(createIdlePomodoroState(), { now: 0 });
    const ignored = skipPomodoroBreak(started, { now: 5_000 });
    expect(ignored).toBe(started);
    expect(ignored.phase).toBe(POMODORO_PHASE.FOCUS);
    expect(ignored.sessionId).toBe(started.sessionId);
  });

  it('goes to a long break after the configured interval, then a new cycle', () => {
    let state = createIdlePomodoroState({
      ...DEFAULT_POMODORO_SETTINGS,
      autoStartBreaks: false,
      longBreakInterval: 4,
    });
    for (let i = 0; i < 4; i += 1) {
      state = startPomodoroSession(state, { now: i * FOCUS_MS, phase: POMODORO_PHASE.FOCUS });
      state = completePomodoroSession(state, { now: (i + 1) * FOCUS_MS });
    }
    expect(state.phase).toBe(POMODORO_PHASE.LONG_BREAK);
    expect(state.sessionCount).toBe(4);
    const skipped = skipPomodoroBreak(state, { now: 4 * FOCUS_MS + 1 });
    expect(skipped.phase).toBe(POMODORO_PHASE.FOCUS);
    expect(skipped.sessionCount).toBe(4);
    expect(describePomodoroCycle(skipped).currentFocusIndex).toBe(1);
  });

  it('treats skipped breaks as interrupted and never as completed focus', () => {
    expect(reducePomodoroState(
      { ...createIdlePomodoroState(), phase: POMODORO_PHASE.SHORT_BREAK, sessionCount: 2 },
      { type: 'SKIP_BREAK', now: 10 },
    )).toMatchObject({
      phase: POMODORO_PHASE.FOCUS,
      sessionCount: 2,
      status: POMODORO_STATUS.IDLE,
    });
  });

  it('reducer start/pause/resume/reset match the product model', () => {
    let state = createIdlePomodoroState();
    state = reducePomodoroState(state, { type: 'START', now: 0, associatedTaskId: null });
    state = reducePomodoroState(state, { type: 'PAUSE', now: 120_000 });
    expect(computeProgressPercent(state, 120_000)).toBe(8);
    state = reducePomodoroState(state, { type: 'RESUME', now: 200_000 });
    expect(computeRemainingMs(state, 200_000)).toBe(FOCUS_MS - 120_000);
    state = reducePomodoroState(state, { type: 'RESET' });
    expect(state.status).toBe(POMODORO_STATUS.IDLE);
    expect(state.accumulatedElapsedMs).toBe(0);
  });
});
