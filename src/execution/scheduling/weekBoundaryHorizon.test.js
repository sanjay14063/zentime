import { describe, expect, it } from 'vitest';
import { runSchedule } from '../engine/runSchedule.js';
import { buildScheduleInputFromLegacy } from '../engine/scheduleInput.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';

const MONDAY = '2026-08-03';
const WEDNESDAY = '2026-08-05';
const SATURDAY = '2026-08-08';
const SUNDAY = '2026-08-09';
const NEXT_MONDAY = '2026-08-10';
const NEXT_TUESDAY = '2026-08-11';
const NEXT_WEDNESDAY = '2026-08-12';

const WEEK_START = new Date(`${MONDAY}T00:00:00.000Z`);

function busyDay(dateKey, startTime, endTime, id) {
  const [startHour, startMinute] = startTime.split(':').map(Number);
  const [endHour, endMinute] = endTime.split(':').map(Number);
  return {
    id,
    title: id,
    start: `${dateKey}T${startTime}:00.000Z`,
    end: `${dateKey}T${endTime}:00.000Z`,
    eventDate: dateKey,
    startMinutes: (startHour * 60) + startMinute,
    endMinutes: (endHour * 60) + endMinute,
  };
}

function sundayOverflowInput(overrides = {}) {
  return {
    now: new Date(`${SUNDAY}T18:00:00.000Z`),
    timezone: 'UTC',
    weekStart: WEEK_START,
    startTime: '08:00',
    endTime: '20:00',
    settings: {
      enableWindDown: false,
      enableMorningBuffer: false,
      windDownMinutes: 0,
      morningBufferMinutes: 0,
    },
    googleCalendarEvents: [
      busyDay(NEXT_MONDAY, '08:00', '17:00', 'mon-busy'),
      busyDay(NEXT_TUESDAY, '08:00', '16:00', 'tue-busy'),
    ],
    tasks: [
      { id: 's1', title: 'Sunday block', estimatedDuration: 120, priority: 5 },
      { id: 's2', title: 'Monday overflow', estimatedDuration: 180, priority: 4 },
      { id: 's3', title: 'Tuesday overflow', estimatedDuration: 180, priority: 3 },
      { id: 's4', title: 'Wednesday overflow', estimatedDuration: 60, priority: 2 },
    ],
    ...overrides,
  };
}

function taskMinutesByDay(result) {
  /** @type {Record<string, number>} */
  const minutes = {};
  for (const block of result.timeline.blocks) {
    if (block.type !== ExecutionBlockType.TASK) continue;
    minutes[block.dateKey] = (minutes[block.dateKey] ?? 0) + (block.endMinutes - block.startMinutes);
  }
  return minutes;
}

describe('week-boundary planning horizon', () => {
  it('does not end the horizon on Sunday when the UI week started Monday', () => {
    const normalized = buildScheduleInputFromLegacy({
      now: new Date(`${SUNDAY}T18:00:00.000Z`),
      timezone: 'UTC',
      weekStart: WEEK_START,
    });

    expect(normalized.planFromDate).toBe(MONDAY);
    expect(normalized.horizonDays).toBe(13);
  });

  it('schedules remaining Sunday work onto Monday', () => {
    const result = runSchedule(sundayOverflowInput());
    const minutes = taskMinutesByDay(result);

    expect(minutes[SUNDAY] ?? 0).toBeGreaterThan(0);
    expect(minutes[SUNDAY] ?? 0).toBeLessThanOrEqual(120);
    expect(minutes[NEXT_MONDAY] ?? 0).toBeGreaterThan(0);
  });

  it('continues Sunday overflow across Monday, Tuesday, and Wednesday', () => {
    const result = runSchedule(sundayOverflowInput());
    const minutes = taskMinutesByDay(result);

    expect(minutes[SUNDAY] ?? 0).toBeGreaterThan(0);
    expect(minutes[NEXT_MONDAY] ?? 0).toBeGreaterThan(0);
    expect(minutes[NEXT_TUESDAY] ?? 0).toBeGreaterThan(0);
    expect(minutes[NEXT_WEDNESDAY] ?? 0).toBeGreaterThan(0);
  });

  it('still schedules mid-week days when today is not Sunday', () => {
    const result = runSchedule({
      now: new Date(`${WEDNESDAY}T10:00:00.000Z`),
      timezone: 'UTC',
      weekStart: WEEK_START,
      startTime: '08:00',
      endTime: '20:00',
      settings: { enableWindDown: false, enableMorningBuffer: false },
      tasks: [
        { id: 'w1', title: 'Wednesday work', estimatedDuration: 60, priority: 5 },
        { id: 'w2', title: 'Thursday work', estimatedDuration: 60, priority: 4 },
      ],
    });

    const minutes = taskMinutesByDay(result);
    expect(minutes[WEDNESDAY] ?? 0).toBeGreaterThan(0);
    expect(result.context.planFromDate).toBe(MONDAY);
    expect(result.context.horizonDays).toBe(9);
  });

  it('keeps Saturday inside the current week window', () => {
    const result = runSchedule({
      now: new Date(`${SATURDAY}T10:00:00.000Z`),
      timezone: 'UTC',
      weekStart: WEEK_START,
      startTime: '08:00',
      endTime: '20:00',
      settings: { enableWindDown: false, enableMorningBuffer: false },
      tasks: [{ id: 'sat', title: 'Saturday work', estimatedDuration: 45, priority: 5 }],
    });

    const minutes = taskMinutesByDay(result);
    expect(minutes[SATURDAY] ?? 0).toBeGreaterThan(0);
  });

  it('does not place a Monday-deadline task after Monday', () => {
    const result = runSchedule(sundayOverflowInput({
      googleCalendarEvents: [busyDay(NEXT_MONDAY, '08:00', '17:00', 'mon-busy')],
      tasks: [
        { id: 'due-mon', title: 'Due Monday', estimatedDuration: 180, priority: 5, deadline: NEXT_MONDAY },
        { id: 'open', title: 'No deadline', estimatedDuration: 180, priority: 3 },
      ],
    }));

    const dueBlocks = result.timeline.blocks.filter(
      (block) => block.type === ExecutionBlockType.TASK && block.taskId === 'due-mon',
    );
    for (const block of dueBlocks) {
      expect(block.dateKey <= NEXT_MONDAY).toBe(true);
    }
  });

  it('lets tasks with no deadline cross the week boundary', () => {
    const result = runSchedule(sundayOverflowInput({
      tasks: [
        { id: 'open-1', title: 'Open 1', estimatedDuration: 120, priority: 5 },
        { id: 'open-2', title: 'Open 2', estimatedDuration: 180, priority: 4 },
        { id: 'open-3', title: 'Open 3', estimatedDuration: 180, priority: 3 },
      ],
    }));

    const laterBlocks = result.timeline.blocks.filter(
      (block) => block.type === ExecutionBlockType.TASK && block.dateKey > SUNDAY,
    );
    expect(laterBlocks.length).toBeGreaterThan(0);
  });

  it('still respects Monday and Tuesday commitments', () => {
    const result = runSchedule(sundayOverflowInput());
    const tasks = result.timeline.blocks.filter((block) => block.type === ExecutionBlockType.TASK);

    for (const block of tasks) {
      if (block.dateKey === NEXT_MONDAY) {
        expect(block.startMinutes).toBeGreaterThanOrEqual(17 * 60);
      }
      if (block.dateKey === NEXT_TUESDAY) {
        expect(block.startMinutes).toBeGreaterThanOrEqual(16 * 60);
      }
    }
  });

  it('stops when future days have no availability instead of looping', () => {
    const blockedWeek = [
      MONDAY, '2026-08-04', WEDNESDAY, '2026-08-06', '2026-08-07', SATURDAY, SUNDAY,
      NEXT_MONDAY, NEXT_TUESDAY, NEXT_WEDNESDAY, '2026-08-13', '2026-08-14', '2026-08-15',
    ].map((dateKey) => busyDay(dateKey, '08:00', '20:00', `busy-${dateKey}`));

    const result = runSchedule({
      now: new Date(`${SUNDAY}T18:00:00.000Z`),
      timezone: 'UTC',
      weekStart: WEEK_START,
      startTime: '08:00',
      endTime: '20:00',
      settings: { enableWindDown: false, enableMorningBuffer: false },
      googleCalendarEvents: blockedWeek,
      tasks: [
        { id: 'stuck', title: 'Cannot fit', estimatedDuration: 60, priority: 5 },
      ],
    });

    const taskBlocks = result.timeline.blocks.filter((block) => block.type === ExecutionBlockType.TASK);
    expect(taskBlocks).toHaveLength(0);
    expect(result.unscheduledTasks.some((task) => task.id === 'stuck')).toBe(true);
    expect(result.context.horizonDays).toBeLessThanOrEqual(28);
  });
});
