import { describe, expect, it } from 'vitest';
import { runSchedule } from '../engine/runSchedule.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { deriveExecutionWindowForDay } from '../input/deriveExecutionWindow.js';
import { CLOCK_GRANULARITY_MINUTES, isClockAligned } from './utils.js';

const BASE = '2026-08-04';

const sleepAnchor = {
  id: 'sleep',
  title: 'Sleep',
  type: 'sleep',
  startTime: '23:00',
  endTime: '08:00',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
};

describe('wind-down availability', () => {
  it('keeps the hour immediately before wind-down available for a task', () => {
    const result = runSchedule({
      now: new Date(`${BASE}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: {
        workingHoursStart: '08:00',
        workingHoursEnd: '23:00',
        windDownMinutes: 60,
        enableWindDown: true,
        bufferMinutes: 0,
      },
      recurringAnchors: [sleepAnchor],
      userBlocks: [{
        id: 'occupied',
        title: 'Occupied',
        dateKey: BASE,
        eventDate: BASE,
        startMinutes: 8 * 60,
        endMinutes: 21 * 60,
        rigidityLevel: 'hard',
      }],
      tasks: [{
        id: 'evening-review',
        title: 'Evening review',
        estimatedDuration: 45,
        priority: 5,
        deadline: BASE,
      }],
    });

    const window = deriveExecutionWindowForDay(
      result.context.commitments,
      BASE,
      result.context.settings,
    );
    expect(window.sleepStart).toBe(23 * 60);
    expect(window.windDownStart).toBe(22 * 60);

    const windDown = result.timeline.blocks.find((block) => (
      block.dateKey === BASE && String(block.title ?? '').toLowerCase() === 'wind-down'
    ));
    expect(windDown).toBeTruthy();
    expect(windDown.startMinutes).toBe(22 * 60);
    expect(windDown.endMinutes).toBe(23 * 60);

    const task = result.timeline.blocks.find((block) => (
      block.type === ExecutionBlockType.TASK && block.taskId === 'evening-review'
    ));
    expect(task).toBeTruthy();
    expect(task.dateKey).toBe(BASE);
    expect(task.startMinutes).toBeGreaterThanOrEqual(21 * 60);
    expect(task.endMinutes).toBeLessThanOrEqual(22 * 60);
    expect(isClockAligned(task.startMinutes, CLOCK_GRANULARITY_MINUTES)).toBe(true);
  });
});
