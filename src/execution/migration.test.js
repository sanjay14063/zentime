import { describe, expect, it } from 'vitest';
import { generateSchedule } from '../services/dayPlanner.js';
import { getWeekBlocksFromPlan } from '../services/weeklyPlanUtils.js';
import { generateWeeklySchedule } from '../services/weeklyPlanner.js';
import { runSchedule } from './engine/runSchedule.js';
import {
  toLegacyDaySchedule,
  toLegacyWeeklyPlan,
  toWeekBlocks,
  getNextTaskBlockFromTimeline,
} from './adapters/timelineAdapter.js';
import { ExecutionBlockType } from './models/ExecutionBlock.ts';
import { buildExecutionContext } from './input/buildExecutionContext.js';
import { validateExecutionContext } from './validation/validateExecutionContext.js';

const BASE = '2026-08-04';

function sampleInput(overrides = {}) {
  return {
    tasks: [
      { id: 't1', title: 'Write report', priority: 5, estimatedDuration: 60, deadline: BASE },
      { id: 't2', title: 'Quick email', priority: 3, estimatedDuration: 30 },
    ],
    projects: [],
    planFromDate: new Date(`${BASE}T10:00:00.000Z`),
    targetDate: new Date(`${BASE}T10:00:00.000Z`),
    weekStart: new Date(`${BASE}T00:00:00.000Z`),
    recurringAnchors: [],
    oneOffEvents: [],
    googleCalendarEvents: [],
    peakHours: ['09:00-12:00'],
    startTime: '08:00',
    endTime: '20:00',
    timezone: 'UTC',
    ...overrides,
  };
}

describe('runSchedule', () => {
  it('is the single scheduling entry point', () => {
    const result = runSchedule(sampleInput());

    expect(result.version).toBe('1.0.0');
    expect(result.timeline.blocks.length).toBeGreaterThan(0);
    expect(result.timeline.days.length).toBe(7);
    expect(result.context.tasks.length).toBe(2);
  });

  it('is deterministic', () => {
    const input = sampleInput();
    const first = runSchedule(input);
    const second = runSchedule(input);

    expect(first.timeline.blocks).toEqual(second.timeline.blocks);
  });
});

describe('timelineAdapter migration', () => {
  it('produces legacy day schedule shape for Today\'s Plan', () => {
    const result = runSchedule(sampleInput());
    const day = toLegacyDaySchedule(result, new Date(`${BASE}T10:00:00.000Z`));

    expect(day.date).toBeTruthy();
    expect(Array.isArray(day.timetable)).toBe(true);
    expect(day.timetable.some((b) => b.type === 'scheduled' && b.sourceType === 'task')).toBe(true);
    expect(Array.isArray(day.blockedTasks)).toBe(true);
    expect(Array.isArray(day.unscheduledTasks)).toBe(true);
    expect(day.strategy).toBeTruthy();
  });

  it('produces legacy weekly plan shape for Timetable', () => {
    const result = runSchedule(sampleInput());
    const weekly = toLegacyWeeklyPlan(result);

    expect(weekly.dateKeys).toHaveLength(7);
    expect(weekly.days).toBeTruthy();
    expect(weekly.strategy.weeklyScheduledMinutes).toBeGreaterThanOrEqual(0);
    expect(weekly.diagnostics.engine).toBe('execution-v1');
  });

  it('produces weekBlocks compatible with Timetable grid', () => {
    const result = runSchedule(sampleInput());
    const weekly = toLegacyWeeklyPlan(result);
    const fromAdapter = toWeekBlocks(result);
    const fromLegacyHelper = getWeekBlocksFromPlan(weekly);

    expect(Object.keys(fromAdapter).length).toBeGreaterThan(0);
    expect(fromAdapter).toEqual(fromLegacyHelper);
  });

  it('extracts next task block from timeline for Pomodoro', () => {
    const result = runSchedule(sampleInput());
    const next = getNextTaskBlockFromTimeline(result.timeline, BASE, 600);

    expect(next).toBeTruthy();
    expect(next?.type).toBe(ExecutionBlockType.TASK);
    expect(next?.taskId).toBeTruthy();
  });
});

describe('facade migration', () => {
  it('generateSchedule delegates to execution engine', () => {
    const response = generateSchedule(sampleInput());

    expect(response.timetable.length).toBeGreaterThan(0);
    expect(response.weeklyPlan).toBeTruthy();
    expect(response.weeklyPlan.diagnostics.engine).toBe('execution-v1');
    expect(response.strategy).toBeTruthy();
  });

  it('generateWeeklySchedule delegates to execution engine', () => {
    const weekly = generateWeeklySchedule(sampleInput());

    expect(weekly.dateKeys).toHaveLength(7);
    expect(weekly.diagnostics.engine).toBe('execution-v1');
    expect(weekly.generatedBlocks.length).toBeGreaterThan(0);
  });

  it('schedules tasks with only a title and duration through the facade', () => {
    const response = generateSchedule(sampleInput({
      tasks: [
        { id: 'a', title: 'Homework assignment', estimatedDuration: 45 },
        { id: 'b', title: 'Reply to email', estimatedDuration: 15 },
      ],
    }));

    const weeklyTaskIds = response.weeklyPlan.generatedBlocks
      .filter((b) => b.sourceType === 'task')
      .map((b) => b.taskId);

    expect(weeklyTaskIds).toContain('a');
    expect(weeklyTaskIds).toContain('b');
  });

  it('schedules tasks without a user duration using estimates', () => {
    const response = generateSchedule(sampleInput({
      tasks: [
        { id: 'a', title: 'Homework assignment', estimatedDuration: 45, durationSource: 'USER' },
        { id: 'b', title: 'Reply to email' },
      ],
    }));

    const scheduledIds = response.weeklyPlan.generatedBlocks.map((b) => b.taskId);
    expect(scheduledIds).toContain('a');
    expect(scheduledIds).toContain('b');
    expect(response.weeklyPlan.needsDurationTasks).toEqual([]);
  });
});

describe('buildExecutionContext integration', () => {
  it('accepts the same inputs as legacy schedulers', () => {
    const input = sampleInput();
    const context = validateExecutionContext(buildExecutionContext({
      tasks: input.tasks,
      projects: input.projects,
      recurringAnchors: input.recurringAnchors,
      oneOffEvents: input.oneOffEvents,
      googleCalendarEvents: input.googleCalendarEvents,
      now: new Date(`${BASE}T10:00:00.000Z`),
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      preferences: { peakHourRanges: input.peakHours },
    }));

    expect(context.tasks.length).toBe(2);
    expect(context.planFromDate).toBe(BASE);
  });
});
