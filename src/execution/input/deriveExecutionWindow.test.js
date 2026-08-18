import { describe, it, expect } from 'vitest';
import {
  deriveExecutionWindowForDay,
  deriveExecutionWindowsByDay,
  buildBufferCommitments,
  formatExecutionWindowDebug,
  isSleepCommitment,
  aggregateVisibleExecutionRange,
} from './deriveExecutionWindow.js';
import { normalizeAllCommitments } from './normalizers/normalizeCommitment.js';
import { normalizeExecutionSettings } from './normalizers/normalizeSettings.js';
import { runSchedule } from '../engine/runSchedule.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';

const BASE = '2026-08-04';
const sleepAnchor = {
  id: 'sleep',
  title: 'Sleep',
  type: 'sleep',
  startTime: '23:00',
  endTime: '08:00',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
};

describe('deriveExecutionWindow', () => {
  it('detects sleep commitments by category or title', () => {
    expect(isSleepCommitment({ category: 'sleep', title: 'Rest' })).toBe(true);
    expect(isSleepCommitment({ title: 'Sleep' })).toBe(true);
    expect(isSleepCommitment({ category: 'work', title: 'Work' })).toBe(false);
  });

  it('derives wake, buffers, and wind-down from overnight sleep', () => {
    const commitments = normalizeAllCommitments({ recurringAnchors: [sleepAnchor] }, BASE, 3);
    const settings = normalizeExecutionSettings({
      morningBufferMinutes: 45,
      windDownMinutes: 60,
    });

    const window = deriveExecutionWindowForDay(commitments, '2026-08-05', settings);
    expect(window).not.toBeNull();
    expect(window.wakeTime).toBe(8 * 60);
    expect(window.morningBufferEnd).toBe(8 * 60 + 45);
    expect(window.executionStarts).toBe(8 * 60 + 45);
    expect(window.sleepStart).toBe(23 * 60);
    expect(window.windDownStart).toBe(22 * 60);
    expect(window.visibleStart).toBe(8 * 60);
    expect(window.visibleEnd).toBe(24 * 60);
  });

  it('formats debug labels for the panel', () => {
    const commitments = normalizeAllCommitments({ recurringAnchors: [sleepAnchor] }, BASE, 3);
    const settings = normalizeExecutionSettings();
    const window = deriveExecutionWindowForDay(commitments, '2026-08-05', settings);

    expect(formatExecutionWindowDebug(window)).toEqual({
      wake: '08:00',
      morningBuffer: '08:00–08:45',
      executionStarts: '08:45',
      windDown: '22:00–23:00',
      sleep: '23:00–08:00',
    });
  });

  it('builds synthetic buffer commitments', () => {
    const commitments = normalizeAllCommitments({ recurringAnchors: [sleepAnchor] }, BASE, 3);
    const settings = normalizeExecutionSettings();
    const window = deriveExecutionWindowForDay(commitments, '2026-08-05', settings);
    const buffers = buildBufferCommitments(window);

    expect(buffers).toHaveLength(2);
    expect(buffers[0]).toMatchObject({
      title: 'Morning Routine',
      category: 'morning_buffer',
      startMinutes: 8 * 60,
      endMinutes: 8 * 60 + 45,
    });
    expect(buffers[1]).toMatchObject({
      category: 'wind_down',
      startMinutes: 22 * 60,
      endMinutes: 23 * 60,
    });
  });

  it('returns null when no sleep commitment exists', () => {
    const settings = normalizeExecutionSettings();
    expect(deriveExecutionWindowForDay([], BASE, settings)).toBeNull();
  });

  it('respects None (0 minutes) morning activation buffer', () => {
    const commitments = normalizeAllCommitments({ recurringAnchors: [sleepAnchor] }, BASE, 3);
    const settings = normalizeExecutionSettings({ morningBufferMinutes: 0 });
    const window = deriveExecutionWindowForDay(commitments, '2026-08-05', settings);

    expect(window.morningActivationBufferMinutes).toBe(0);
    expect(window.executionStarts).toBe(8 * 60);
    expect(formatExecutionWindowDebug(window).morningBuffer).toBe('None');
    expect(buildBufferCommitments(window).some((b) => b.category === 'morning_buffer')).toBe(false);
  });

  it('supports 30 minute morning activation buffer preset', () => {
    const commitments = normalizeAllCommitments({ recurringAnchors: [sleepAnchor] }, BASE, 3);
    const settings = normalizeExecutionSettings({ morningBufferMinutes: 30 });
    const window = deriveExecutionWindowForDay(commitments, '2026-08-05', settings);

    expect(window.morningActivationBufferMinutes).toBe(30);
    expect(window.executionStarts).toBe(8 * 60 + 30);
  });

  it('maps windows across the horizon', () => {
    const commitments = normalizeAllCommitments({ recurringAnchors: [sleepAnchor] }, BASE, 3);
    const settings = normalizeExecutionSettings();
    const map = deriveExecutionWindowsByDay(
      commitments,
      ['2026-08-04', '2026-08-05', '2026-08-06'],
      settings
    );

    expect(map.size).toBeGreaterThan(0);
    expect(map.get('2026-08-05')?.wakeTime).toBe(8 * 60);
  });

  it('aggregateVisibleExecutionRange accepts Map or plain object', () => {
    const window = {
      visibleStart: 8 * 60,
      visibleEnd: 24 * 60,
    };
    const map = new Map([['2026-08-05', window]]);
    expect(aggregateVisibleExecutionRange(map)).toEqual({
      startMinutes: 8 * 60,
      endMinutes: 24 * 60,
    });
    expect(aggregateVisibleExecutionRange({ '2026-08-05': window })).toEqual({
      startMinutes: 8 * 60,
      endMinutes: 24 * 60,
    });
    expect(aggregateVisibleExecutionRange(null)).toBeNull();
  });

  it('scheduler treats morning activation buffer as a hard unavailable commitment', () => {
    const result = runSchedule({
      tasks: [{
        id: 'focus-1',
        title: 'Deep work session',
        estimatedDuration: 90,
        priority: 5,
      }],
      recurringAnchors: [sleepAnchor],
      planFromDate: new Date('2026-08-05T08:00:00.000Z'),
      targetDate: new Date('2026-08-05T08:00:00.000Z'),
      weekStart: new Date('2026-08-04T00:00:00.000Z'),
      settings: { morningBufferMinutes: 45 },
      timezone: 'UTC',
    }, { optimize: false });

    const morningRoutine = result.context.commitments.find(
      (commitment) => commitment.category === 'morning_buffer'
        && commitment.dateKey === '2026-08-05'
    );
    expect(morningRoutine).toMatchObject({
      title: 'Morning Routine',
      startMinutes: 8 * 60,
      endMinutes: 8 * 60 + 45,
      isHard: true,
    });

    const dayTasks = result.timeline.blocks.filter(
      (block) => block.type === ExecutionBlockType.TASK && block.dateKey === '2026-08-05'
    );
    for (const block of dayTasks) {
      expect(block.startMinutes).toBeGreaterThanOrEqual(8 * 60 + 45);
    }
  });
});
