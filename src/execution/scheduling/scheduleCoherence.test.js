import { describe, expect, it } from 'vitest';

import { runSchedule } from '../engine/runSchedule.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { DEFAULT_SCHEDULING_CONFIG } from '../config/schedulingConfig.js';
import { runSchedulerV1 } from './schedulerV1.js';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';

const MONDAY = '2026-08-03';
const SATURDAY = '2026-08-08';
const SUNDAY = '2026-08-09';
const NEXT_MONDAY = '2026-08-10';
const NEXT_TUESDAY = '2026-08-11';

function schedule(overrides = {}, options = {}) {
  return runSchedule({
    timezone: 'UTC',
    startTime: '08:00',
    endTime: '20:00',
    settings: {
      enableWindDown: false,
      enableMorningBuffer: false,
      windDownMinutes: 0,
      morningBufferMinutes: 0,
    },
    ...overrides,
  }, options);
}

function taskBlocks(result, dateKey) {
  return result.timeline.blocks
    .filter((block) => block.type === ExecutionBlockType.TASK && (!dateKey || block.dateKey === dateKey))
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMinutes - b.startMinutes);
}

function interiorGaps(result, dateKey) {
  const tasks = taskBlocks(result, dateKey);
  /** @type {Array<{ startMinutes: number, endMinutes: number, minutes: number, labeled: boolean, kind: string|null }>} */
  const gaps = [];

  for (let i = 1; i < tasks.length; i += 1) {
    const startMinutes = tasks[i - 1].endMinutes;
    const endMinutes = tasks[i].startMinutes;
    const minutes = endMinutes - startMinutes;
    if (minutes <= 0) continue;

    const covering = result.timeline.blocks.find((block) =>
      block.dateKey === dateKey
      && block.startMinutes < endMinutes
      && block.endMinutes > startMinutes
      && block.type !== ExecutionBlockType.TASK
    );

    gaps.push({
      startMinutes,
      endMinutes,
      minutes,
      labeled: Boolean(covering),
      kind: covering?.recoveryKind ?? covering?.type ?? null,
    });
  }

  return gaps;
}

describe('schedule coherence', () => {
  it('places several tasks through a long day without unexplained 1–2 hour holes', () => {
    const result = schedule({
      now: new Date(`${MONDAY}T07:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: Array.from({ length: 6 }, (_, index) => ({
        id: `work-${index}`,
        title: `Work ${index}`,
        estimatedDuration: 60,
        energy: index % 2 === 0 ? 'high' : 'medium',
        priority: 4,
      })),
    });

    const mondayTasks = taskBlocks(result, MONDAY);
    expect(mondayTasks.length).toBeGreaterThanOrEqual(3);

    for (const gap of interiorGaps(result, MONDAY)) {
      if (gap.minutes < 60) continue;
      expect(gap.labeled, `unexplained ${gap.minutes}m gap ${gap.startMinutes}–${gap.endMinutes}`).toBe(true);
    }
  });

  it('labels intentional leftover interior time as recovery / free time', () => {
    const result = schedule({
      now: new Date(`${MONDAY}T07:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: [
        { id: 'early', title: 'Morning deep', estimatedDuration: 90, energy: 'high', priority: 5 },
        { id: 'late', title: 'Evening wrap', estimatedDuration: 45, energy: 'low', priority: 2 },
      ],
    });

    const gaps = interiorGaps(result, MONDAY).filter((gap) => gap.minutes > DEFAULT_SCHEDULING_CONFIG.recovery.long.maxMinutes);
    if (gaps.length === 0) return;

    expect(gaps.every((gap) => gap.kind === 'free' || gap.kind === 'COMMITMENT')).toBe(true);
  });

  it('can schedule eligible work on Saturday', () => {
    const result = schedule({
      now: new Date(`${SATURDAY}T08:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: [{ id: 'sat', title: 'Saturday reading', estimatedDuration: 60, energy: 'medium', priority: 4 }],
    });

    expect(taskBlocks(result, SATURDAY).length).toBeGreaterThan(0);
  });

  it('can schedule eligible work on Sunday', () => {
    const result = schedule({
      now: new Date(`${SUNDAY}T08:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: [{ id: 'sun', title: 'Sunday draft', estimatedDuration: 60, energy: 'medium', priority: 4 }],
    });

    expect(taskBlocks(result, SUNDAY).length).toBeGreaterThan(0);
  });

  it('carries unfinished Sunday work onto Monday when Monday has room', () => {
    const result = schedule({
      now: new Date(`${SUNDAY}T08:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: [
        { id: 's1', title: 'Sunday block', estimatedDuration: 180, energy: 'high', priority: 5 },
        { id: 's2', title: 'Overflow A', estimatedDuration: 180, energy: 'high', priority: 4 },
        { id: 's3', title: 'Overflow B', estimatedDuration: 180, energy: 'medium', priority: 3 },
        { id: 's4', title: 'Monday leftover', estimatedDuration: 90, energy: 'medium', priority: 2 },
      ],
    });

    expect(taskBlocks(result, SUNDAY).length).toBeGreaterThan(0);
    expect(taskBlocks(result, NEXT_MONDAY).length).toBeGreaterThan(0);
    expect(result.context.horizonDays).toBeGreaterThan(1);
    expect(result.context.planningEnd.dateKey >= NEXT_TUESDAY).toBe(true);
  });

  it('does not insert lunch without an explicit lunch setting or commitment', () => {
    const result = schedule({
      now: new Date(`${SATURDAY}T08:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: Array.from({ length: 6 }, (_, index) => ({
        id: `sat-${index}`,
        title: `Saturday ${index}`,
        estimatedDuration: 60,
        energy: 'medium',
        priority: 4,
      })),
    });

    expect(result.timeline.blocks.some((block) => block.recoveryKind === 'lunch')).toBe(false);
  });

  it('does not duplicate lunch when a calendar event already covers midday', () => {
    const result = schedule({
      now: new Date(`${MONDAY}T07:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      schedulingConfig: { lunch: { enabled: true } },
      googleCalendarEvents: [{
        id: 'school-lunch',
        title: 'School lunch',
        start: `${MONDAY}T12:00:00.000Z`,
        end: `${MONDAY}T12:45:00.000Z`,
        eventDate: MONDAY,
        startMinutes: 12 * 60,
        endMinutes: 12 * 60 + 45,
      }],
      tasks: Array.from({ length: 5 }, (_, index) => ({
        id: `m-${index}`,
        title: `Task ${index}`,
        estimatedDuration: 60,
        energy: 'medium',
        priority: 4,
      })),
    });

    const lunches = result.timeline.blocks.filter((block) => block.recoveryKind === 'lunch');
    expect(lunches).toEqual([]);
    expect(result.timeline.blocks.some((block) =>
      block.type === ExecutionBlockType.COMMITMENT && /lunch/i.test(String(block.title))
    )).toBe(true);
  });

  it('schedules work on a day with no school commitment', () => {
    const result = schedule({
      now: new Date(`${SATURDAY}T08:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: [{ id: 'open', title: 'Open Saturday', estimatedDuration: 45, energy: 'low', priority: 3 }],
    });

    expect(taskBlocks(result, SATURDAY).some((block) => block.taskId === 'open')).toBe(true);
  });

  it('keeps calendar commitments authoritative', () => {
    const result = schedule({
      now: new Date(`${MONDAY}T07:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      googleCalendarEvents: [{
        id: 'class',
        title: 'Physics',
        start: `${MONDAY}T09:00:00.000Z`,
        end: `${MONDAY}T12:00:00.000Z`,
        eventDate: MONDAY,
        startMinutes: 9 * 60,
        endMinutes: 12 * 60,
      }],
      tasks: [{ id: 'after', title: 'Homework', estimatedDuration: 60, energy: 'medium', priority: 5 }],
    });

    const physics = result.timeline.blocks.find((block) => block.title === 'Physics');
    expect(physics?.type).toBe(ExecutionBlockType.COMMITMENT);
    const homework = taskBlocks(result, MONDAY).find((block) => block.taskId === 'after');
    expect(homework).toBeTruthy();
    expect(
      homework.endMinutes <= physics.startMinutes
      || homework.startMinutes >= physics.endMinutes,
    ).toBe(true);
  });

  it('does not place a due-today task after its deadline day', () => {
    const result = schedule({
      now: new Date(`${SUNDAY}T08:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: [
        { id: 'due', title: 'Due Monday', estimatedDuration: 90, energy: 'high', priority: 5, deadline: NEXT_MONDAY },
        { id: 'later', title: 'Open', estimatedDuration: 90, energy: 'medium', priority: 2 },
      ],
    });

    for (const block of taskBlocks(result).filter((item) => item.taskId === 'due')) {
      expect(block.dateKey <= NEXT_MONDAY).toBe(true);
    }
  });

  it('does not pack every minute of the working day', () => {
    const result = schedule({
      now: new Date(`${MONDAY}T07:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: Array.from({ length: 4 }, (_, index) => ({
        id: `light-${index}`,
        title: `Light ${index}`,
        estimatedDuration: 45,
        energy: 'medium',
        priority: 3,
      })),
    });

    const span = 12 * 60;
    const occupied = result.timeline.blocks
      .filter((block) => block.dateKey === MONDAY)
      .reduce((sum, block) => sum + (block.endMinutes - block.startMinutes), 0);

    expect(occupied).toBeLessThan(span);
  });

  it('still prefers higher-priority work when several tasks compete', () => {
    const result = schedule({
      now: new Date(`${MONDAY}T07:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: [
        { id: 'low', title: 'Low', estimatedDuration: 60, energy: 'medium', priority: 1 },
        { id: 'high', title: 'High', estimatedDuration: 60, energy: 'medium', priority: 5 },
      ],
    });

    const high = taskBlocks(result).find((block) => block.taskId === 'high');
    const low = taskBlocks(result).find((block) => block.taskId === 'low');
    expect(high).toBeTruthy();
    if (high && low && high.dateKey === low.dateKey) {
      expect(high.startMinutes).toBeLessThanOrEqual(low.startMinutes);
    }
  });

  it('keeps sequential project order', () => {
    const result = schedule({
      now: new Date(`${MONDAY}T07:00:00.000Z`),
      weekStart: new Date(`${MONDAY}T00:00:00.000Z`),
      tasks: [
        { id: 'a', title: 'First', projectId: 'p1', sortOrder: 1, estimatedDuration: 30 },
        { id: 'b', title: 'Second', projectId: 'p1', sortOrder: 2, estimatedDuration: 30 },
      ],
      projects: [{ id: 'p1', name: 'Seq', executionMode: 'sequential', taskIds: ['a', 'b'] }],
    });

    const ids = taskBlocks(result).map((block) => block.taskId);
    expect(ids).toContain('a');
    expect(ids).not.toContain('b');
  });

  it('places leftover-capacity work into a large remaining window instead of skipping it', () => {
    const context = validateExecutionContext(buildExecutionContext({
      now: new Date(`${MONDAY}T06:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: MONDAY,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      tasks: [
        { id: 'big-1', title: 'Big one', estimatedDuration: 90, energy: 'high', priority: 5 },
        { id: 'fit', title: 'Fits remainder', estimatedDuration: 45, energy: 'medium', priority: 4 },
      ],
    }));

    const result = runSchedulerV1(context);
    expect(taskBlocks(result, MONDAY).some((block) => block.taskId === 'fit')).toBe(true);
  });

  it('records why a window was left empty when tracing is enabled', () => {
    const context = validateExecutionContext(buildExecutionContext({
      now: new Date(`${MONDAY}T06:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: MONDAY,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '09:00' },
      tasks: [{ id: 'too-long', title: 'Too long', estimatedDuration: 120, energy: 'high', priority: 5 }],
    }));
    context.schedulingTrace = [];

    runSchedulerV1(context);
    expect(context.schedulingTrace.some((event) => event.type === 'no_slot' || event.type === 'placed_session')).toBe(true);
  });
});
