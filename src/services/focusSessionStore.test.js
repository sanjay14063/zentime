import { describe, expect, it } from 'vitest';
import { toFirestoreFocusSession } from './focusSessionStore.js';

describe('focusSessionStore payload', () => {
  it('never invents a General project and writes elapsed time, not wall-clock', () => {
    const payload = toFirestoreFocusSession('user-1', {
      sessionId: 'pomo_1',
      phase: 'focus',
      outcome: 'completed',
      elapsedMs: 25 * 60 * 1000,
      configuredDurationMs: 25 * 60 * 1000,
      associatedTaskId: null,
      associatedProjectId: null,
      completedAt: Date.parse('2026-09-21T10:00:00'),
      startedAt: Date.parse('2026-09-21T09:35:00'),
    });
    expect(payload.userId).toBe('user-1');
    expect(payload.projectId).toBeNull();
    expect(payload.associatedProjectId).toBeNull();
    expect(payload.completed).toBe(true);
    expect(payload.elapsedMs).toBe(25 * 60 * 1000);
    expect(payload.duration).toBe(25);
    expect(payload.localDateKey).toBe('2026-09-21');
  });

  it('marks interrupted sessions as not completed', () => {
    const payload = toFirestoreFocusSession('user-1', {
      sessionId: 'pomo_2',
      phase: 'focus',
      outcome: 'interrupted',
      skipped: true,
      elapsedMs: 8 * 60 * 1000,
      configuredDurationMs: 25 * 60 * 1000,
      completedAt: Date.now(),
    });
    expect(payload.completed).toBe(false);
    expect(payload.interrupted).toBe(true);
  });
});
