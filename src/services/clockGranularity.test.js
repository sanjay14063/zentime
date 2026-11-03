import { describe, expect, it } from 'vitest';
import { runSchedule } from '../execution/engine/runSchedule.js';
import { ExecutionBlockType } from '../execution/models/ExecutionBlock.ts';
import { CLOCK_GRANULARITY_MINUTES, isClockAligned } from '../execution/scheduling/utils.js';
import { overlayUserBlockOnScheduledBlock } from './timetableModels.js';
import { buildScheduleInputSignature } from '../hooks/scheduleInputSignature.js';

const BASE = '2026-08-04';

function input(overrides = {}) {
  return {
    tasks: [{
      id: 't1',
      title: 'Essay',
      priority: 5,
      estimatedDuration: 60,
      deadline: BASE,
    }],
    targetDate: new Date(`${BASE}T10:00:00.000Z`),
    weekStart: new Date(`${BASE}T00:00:00.000Z`),
    timezone: 'UTC',
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
    googleCalendarEvents: [{
      id: 'g1',
      title: 'Class',
      start: `${BASE}T00:00:00.000Z`,
      end: `${BASE}T00:00:00.000Z`,
      sourceType: 'google_calendar',
      eventDate: BASE,
      startMinutes: 8 * 60,
      endMinutes: 16 * 60 + 32,
    }],
    ...overrides,
  };
}

describe('clock granularity', () => {
  it('places tasks on 5-minute starts even when a calendar event ends off-grid', () => {
    const result = runSchedule(input());
    const tasks = result.timeline.blocks.filter((block) => block.type === ExecutionBlockType.TASK);
    expect(tasks.length).toBeGreaterThan(0);
    for (const task of tasks) {
      expect(isClockAligned(task.startMinutes, CLOCK_GRANULARITY_MINUTES)).toBe(true);
      expect(task.endMinutes - task.startMinutes).toBeGreaterThan(0);
    }
    const calendar = result.timeline.blocks.find((block) => block.title === 'Class');
    expect(calendar.endMinutes).toBe(16 * 60 + 32);
    const sameDayTasks = tasks.filter((block) => block.dateKey === BASE);
    expect(sameDayTasks.length).toBeGreaterThan(0);
    for (const task of sameDayTasks) {
      expect(task.startMinutes).toBeGreaterThanOrEqual(16 * 60 + 35);
      expect(task.startMinutes).not.toBe(16 * 60 + 32);
    }
  });

  it('keeps a manually placed commitment exactly where the user put it and still aligns tasks', () => {
    const before = input({
      userBlocks: [{
        id: 'basketball',
        title: 'Basketball',
        dateKey: BASE,
        eventDate: BASE,
        startMinutes: 19 * 60,
        endMinutes: 20 * 60 + 45,
        rigidityLevel: 'hard',
      }],
    });
    const after = {
      ...before,
      userBlocks: [{
        ...before.userBlocks[0],
        startMinutes: 17 * 60 + 30,
        endMinutes: 19 * 60 + 15,
        updatedAt: '2026-08-04T12:00:00.000Z',
      }],
    };
    expect(buildScheduleInputSignature(before)).not.toBe(buildScheduleInputSignature(after));
    const result = runSchedule(after);
    const basketball = result.timeline.blocks.find((block) => block.title === 'Basketball');
    expect(basketball.startMinutes).toBe(17 * 60 + 30);
    expect(basketball.endMinutes).toBe(19 * 60 + 15);
    const tasks = result.timeline.blocks.filter((block) => block.type === ExecutionBlockType.TASK);
    for (const task of tasks) {
      expect(isClockAligned(task.startMinutes)).toBe(true);
      const overlaps = task.startMinutes < basketball.endMinutes && basketball.startMinutes < task.endMinutes
        && task.dateKey === basketball.dateKey;
      expect(overlaps).toBe(false);
    }
  });

  it('does not overlay user template times onto a scheduled occurrence', () => {
    const merged = overlayUserBlockOnScheduledBlock(
      { startMinutes: 17 * 60 + 30, endMinutes: 19 * 60 + 15, title: 'Basketball' },
      { id: 'basketball', startMinutes: 19 * 60, endMinutes: 20 * 60 + 45 },
    );
    expect(merged.startMinutes).toBe(17 * 60 + 30);
  });
});
