import { describe, expect, it } from 'vitest';
import { deriveExecutionBlockAwareness } from './executionBlockAwareness.js';

describe('executionBlockAwareness', () => {
  it('derives current, next, break, and commitment blocks for today', () => {
    const timeline = {
      blocks: [
        { id: 't1', type: 'TASK', taskId: 'a', dateKey: '2026-08-05', startMinutes: 540, endMinutes: 600, title: 'Essay' },
        { id: 'b1', type: 'BREAK', dateKey: '2026-08-05', startMinutes: 600, endMinutes: 615, title: 'Break' },
        { id: 'c1', type: 'COMMITMENT', dateKey: '2026-08-05', startMinutes: 720, endMinutes: 780, title: 'Meeting' },
        { id: 't2', type: 'TASK', taskId: 'b', dateKey: '2026-08-05', startMinutes: 780, endMinutes: 840, title: 'Code' },
      ],
    };

    const awareness = deriveExecutionBlockAwareness({
      timeline,
      dateKey: '2026-08-05',
      nowMinutes: 570,
    });

    expect(awareness.currentBlock?.taskId).toBe('a');
    expect(awareness.nextBlock?.taskId).toBe('b');
    expect(awareness.upcomingBreak?.id).toBe('b1');
    expect(awareness.upcomingCommitment?.id).toBe('c1');
  });

  it('finds the next task on a future day when today has none left', () => {
    const timeline = {
      blocks: [
        { id: 't1', type: 'TASK', taskId: 'a', dateKey: '2026-08-09', startMinutes: 540, endMinutes: 600, title: 'Done' },
        { id: 't2', type: 'TASK', taskId: 'b', dateKey: '2026-08-10', startMinutes: 540, endMinutes: 600, title: 'Tomorrow' },
      ],
    };

    const awareness = deriveExecutionBlockAwareness({
      timeline,
      dateKey: '2026-08-09',
      nowMinutes: 23 * 60 + 44,
    });

    expect(awareness.currentBlock).toBeNull();
    expect(awareness.nextBlock?.taskId).toBe('b');
    expect(awareness.nextBlock?.dateKey).toBe('2026-08-10');
  });

  it('marks inSleepWindow when a sleep commitment is active', () => {
    const timeline = {
      blocks: [
        {
          id: 'sleep',
          type: 'COMMITMENT',
          category: 'sleep',
          title: 'Sleep',
          dateKey: '2026-08-09',
          startMinutes: 1380,
          endMinutes: 1440,
        },
      ],
    };

    const awareness = deriveExecutionBlockAwareness({
      timeline,
      dateKey: '2026-08-09',
      nowMinutes: 1410,
    });

    expect(awareness.inSleepWindow).toBe(true);
    expect(awareness.currentProtectedBlock?.id).toBe('sleep');
    expect(awareness.currentBlock).toBeNull();
  });
});
