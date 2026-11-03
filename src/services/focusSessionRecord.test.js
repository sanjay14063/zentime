import { describe, expect, it } from 'vitest';
import {
  formatFocusClock,
  interpretDurationMs,
  isCompletedFocusSession,
  localDateKeyForSession,
  localHourForSession,
  resolveSessionProjectId,
  shouldPersistSessionOutcome,
  summarizeFocusSessions,
} from './focusSessionRecord.js';

describe('focusSessionRecord', () => {
  it('counts only completed focus sessions', () => {
    expect(isCompletedFocusSession({
      sessionType: 'focus',
      completed: true,
    })).toBe(true);
    expect(isCompletedFocusSession({
      phase: 'focus',
      outcome: 'completed',
    })).toBe(true);
    expect(isCompletedFocusSession({
      sessionType: 'focus',
      skipped: true,
      completed: false,
    })).toBe(false);
    expect(isCompletedFocusSession({
      sessionType: 'shortBreak',
      completed: true,
    })).toBe(false);
    expect(isCompletedFocusSession({
      sessionType: 'focus',
      outcome: 'interrupted',
    })).toBe(false);
  });

  it('does not invent duration when it is missing', () => {
    expect(interpretDurationMs({})).toBe(0);
    expect(interpretDurationMs({ duration: 25 })).toBe(25 * 60 * 1000);
    expect(interpretDurationMs({ duration: 1500 })).toBe(25 * 60 * 1000);
    expect(interpretDurationMs({ durationMs: 45 * 60 * 1000 })).toBe(45 * 60 * 1000);
    expect(interpretDurationMs({ durationMs: -12 })).toBe(0);
  });

  it('groups completions by local calendar day, not UTC', () => {
    const session = {
      completedAt: new Date(2026, 8, 21, 18, 30, 0),
      sessionType: 'focus',
      completed: true,
    };
    expect(localDateKeyForSession(session)).toBe('2026-09-21');
    expect(localHourForSession(session)).toBe(18);
  });

  it('attributes projects only from explicit ids or the linked task', () => {
    const tasks = [{ id: 't1', projectId: 'p1' }];
    expect(resolveSessionProjectId({ associatedProjectId: 'p2' }, tasks)).toBe('p2');
    expect(resolveSessionProjectId({ associatedTaskId: 't1' }, tasks)).toBe('p1');
    expect(resolveSessionProjectId({}, tasks)).toBeNull();
  });

  it('summarizes today without counting breaks or interrupts', () => {
    const now = new Date('2026-09-21T15:00:00');
    const summary = summarizeFocusSessions([
      {
        sessionType: 'focus',
        completed: true,
        duration: 25,
        completedAt: '2026-09-21T10:00:00',
      },
      {
        sessionType: 'focus',
        completed: true,
        duration: 45,
        completedAt: '2026-09-21T11:00:00',
      },
      {
        sessionType: 'shortBreak',
        completed: true,
        duration: 5,
        completedAt: '2026-09-21T10:25:00',
      },
      {
        sessionType: 'focus',
        skipped: true,
        completed: false,
        duration: 10,
        completedAt: '2026-09-21T12:00:00',
      },
    ], now);
    expect(summary.completedToday).toBe(2);
    expect(summary.focusedMinutesToday).toBe(70);
    expect(summary.standaloneToday).toBe(2);
    expect(summary.linkedToday).toBe(0);
    expect(formatFocusClock(summary.focusedMinutesToday)).toBe('1h 10m');
  });

  it('includes a live completed outcome that has not landed in stored sessions yet', () => {
    const now = new Date('2026-09-21T15:00:00');
    const stored = [{
      sessionId: 'pomo_1',
      sessionType: 'focus',
      completed: true,
      duration: 25,
      completedAt: '2026-09-21T10:00:00',
    }];
    const live = {
      sessionId: 'pomo_2',
      phase: 'focus',
      outcome: 'completed',
      elapsedMs: 25 * 60 * 1000,
      completedAt: '2026-09-21T14:00:00',
    };
    expect(summarizeFocusSessions(stored, now, live).completedToday).toBe(2);
    expect(summarizeFocusSessions(stored, now, stored[0]).completedToday).toBe(1);
  });

  it('persists completed sessions and meaningful interrupts only', () => {
    expect(shouldPersistSessionOutcome({
      sessionId: 'pomo_1',
      elapsedMs: 25 * 60 * 1000,
      outcome: 'completed',
    })).toBe(true);
    expect(shouldPersistSessionOutcome({
      sessionId: 'pomo_1',
      elapsedMs: 500,
      outcome: 'interrupted',
    })).toBe(false);
    expect(shouldPersistSessionOutcome({
      sessionId: 'pomo_1',
      elapsedMs: 120_000,
      outcome: 'interrupted',
    })).toBe(true);
  });
});
