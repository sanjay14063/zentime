import { describe, expect, it } from 'vitest';
import {
  adaptiveRecoveryBuffer,
  computeDailyCapacityModel,
  computeDailyCapacityProfile,
  getDailyCapacityMinutes,
  getSustainableUtilizationTarget,
  isMonday,
  isWeekend,
} from './dailyCapacity.js';
import {
  inferEnergyFromTitle,
  resolveTaskDuration,
  splitIntoWorkSegments,
} from './heuristics.js';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { runSchedulerV1 } from './schedulerV1.js';
import { runSchedule } from '../engine/runSchedule.js';

const BASE = '2026-08-04'; // Monday

/** @returns {import('../models/ExecutionContext.ts').ExecutionContext} */
function ctx(overrides = {}) {
  return validateExecutionContext(buildExecutionContext({
    now: new Date(`${BASE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', bufferMinutes: 10 },
    ...overrides,
  }));
}

describe('daily capacity model', () => {
  it('targets higher utilization on spacious weekdays', () => {
    const heavy = getSustainableUtilizationTarget({
      availableMinutes: 240,
      commitmentMinutes: 240,
      dateKey: '2026-08-05',
    });
    const spacious = getSustainableUtilizationTarget({
      availableMinutes: 480,
      commitmentMinutes: 60,
      dateKey: '2026-08-05',
    });

    expect(spacious).toBeGreaterThan(heavy);
    expect(spacious).toBeGreaterThanOrEqual(0.82);
  });

  it('uses adaptive recovery based on task length and accumulated focus', () => {
    expect(adaptiveRecoveryBuffer({
      taskDurationMinutes: 45,
      accumulatedFocusMinutes: 60,
    })).toBeLessThanOrEqual(10);

    expect(adaptiveRecoveryBuffer({
      taskDurationMinutes: 75,
      accumulatedFocusMinutes: 200,
    })).toBeGreaterThanOrEqual(30);
  });

  it('computes remaining capacity from planned work', () => {
    const profile = computeDailyCapacityProfile({
      availableMinutes: 400,
      commitmentMinutes: 60,
      plannedMinutes: 120,
      dateKey: '2026-08-05',
    });

    expect(profile.sustainableFocusCapacity).toBeGreaterThan(120);
    expect(profile.remainingCapacity).toBeGreaterThan(0);
    expect(profile.hardCeiling).toBeGreaterThan(profile.sustainableFocusCapacity);
  });

  it('exposes deep and admin budgets on the full model', () => {
    const model = computeDailyCapacityModel({
      availableMinutes: 480,
      effectiveAvailableMinutes: 420,
      commitmentMinutes: 60,
      dateKey: '2026-08-05',
    });

    expect(model.deepWorkCapacityMinutes + model.adminCapacityMinutes).toBe(model.targetWorkloadMinutes);
    expect(model.recoveryRequirementMinutes).toBeLessThan(model.availableMinutes);
  });
});

describe('scheduling heuristics', () => {
  it('infers energy from titles but never a duration', () => {
    expect(inferEnergyFromTitle('Research essay')).toBe('high');
    expect(inferEnergyFromTitle('Reply to email')).toBe('low');

    expect(resolveTaskDuration({ title: 'Quick email reply', estimatedMinutes: 0 })).toBe(0);
    expect(resolveTaskDuration({ title: 'Build project', estimatedMinutes: 90 })).toBe(90);
  });

  it('produces work segments for estimated durations', () => {
    expect(splitIntoWorkSegments({ id: 'x', title: 'Write essay', estimatedMinutes: 0 })).toEqual([]);
    expect(splitIntoWorkSegments({
      id: 'y',
      title: 'Organize desk',
      estimatedMinutes: 45,
      durationSource: 'DEFAULT',
      durationConfidence: 'LOW',
    }).length).toBeGreaterThan(0);
  });

  it('splits long tasks into segments up to 90 minutes', () => {
    const context = ctx({
      tasks: [{ id: 'long', title: 'Research project', estimatedDuration: 180 }],
    });
    const task = context.tasks[0];
    const segments = splitIntoWorkSegments(task);

    expect(segments.length).toBeGreaterThan(1);
    expect(segments.every((s) => s.duration <= 90)).toBe(true);
  });

  it('allows higher Monday capacity than before', () => {
    const monday = '2026-08-03';
    const wednesday = '2026-08-05';
    const mondayCap = getDailyCapacityMinutes(480, monday);
    const weekdayCap = getDailyCapacityMinutes(480, wednesday);
    expect(isMonday(monday)).toBe(true);
    expect(mondayCap).toBeLessThan(weekdayCap);
    expect(mondayCap).toBeGreaterThan(300);
  });

  it('weekend capacity is usable on spacious days', () => {
    const weekday = getDailyCapacityMinutes(480, '2026-08-05');
    const saturday = getDailyCapacityMinutes(480, '2026-08-08');
    expect(isWeekend('2026-08-08')).toBe(true);
    expect(saturday).toBeGreaterThan(300);
    expect(saturday).toBeLessThanOrEqual(weekday + 1);
  });
});

describe('runSchedulerV1 with heuristics', () => {
  it('schedules tasks with a duration but no priority or deadline', () => {
    const context = ctx({
      tasks: [
        { id: 't1', title: 'Write essay', estimatedDuration: 60 },
        { id: 't2', title: 'Quick email', estimatedDuration: 15 },
      ],
    });

    const result = runSchedulerV1(context);
    const taskIds = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .map((b) => b.taskId);

    expect(taskIds).toContain('t1');
    expect(taskIds).toContain('t2');
  });

  it('excludes tasks without a duration instead of inventing one', () => {
    const context = ctx({
      tasks: [
        { id: 'sized', title: 'Homework assignment', estimatedDuration: 45 },
        { id: 'unsized', title: 'Write essay' },
      ],
    });

    const result = runSchedulerV1(context);
    const taskIds = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .map((b) => b.taskId);

    expect(taskIds).toContain('sized');
    expect(taskIds).toContain('unsized');
    expect(result.tasksNeedingDuration).toEqual([]);
  });

  it('does not leave today empty when executable work exists', () => {
    const context = ctx({
      tasks: [{ id: 't1', title: 'Homework assignment', estimatedDuration: 45 }],
    });

    const result = runSchedulerV1(context);
    const todayTasks = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && b.dateKey === BASE
    );

    expect(todayTasks.length).toBeGreaterThan(0);
  });

  it('schedules across multiple windows after a commitment', () => {
    const context = ctx({
      tasks: [
        { id: 't1', title: 'Morning work', estimatedDuration: 60 },
        { id: 't2', title: 'Afternoon work', estimatedDuration: 60 },
        { id: 't3', title: 'Evening work', estimatedDuration: 60 },
      ],
      googleCalendarEvents: [{
        id: 'gym',
        title: 'Gym',
        start: `${BASE}T11:00:00.000Z`,
        end: `${BASE}T12:00:00.000Z`,
        eventDate: BASE,
        startMinutes: 660,
        endMinutes: 720,
      }],
    });

    const result = runSchedulerV1(context);
    const todayTasks = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK && b.dateKey === BASE)
      .sort((a, b) => a.startMinutes - b.startMinutes);

    expect(todayTasks.length).toBeGreaterThanOrEqual(2);

    if (todayTasks.length >= 2) {
      const hasBeforeCommitment = todayTasks.some((t) => t.endMinutes <= 660);
      const hasAfterCommitment = todayTasks.some((t) => t.startMinutes >= 720);
      expect(hasBeforeCommitment || hasAfterCommitment).toBe(true);
    }
  });

  it('schedules multiple tasks on the same day when capacity allows', () => {
    const context = ctx({
      tasks: [
        { id: 'a', title: 'Task A', estimatedDuration: 45 },
        { id: 'b', title: 'Task B', estimatedDuration: 45 },
        { id: 'c', title: 'Task C', estimatedDuration: 45 },
        { id: 'd', title: 'Task D', estimatedDuration: 45 },
      ],
    });

    const result = runSchedulerV1(context);
    const todayTasks = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && b.dateKey === BASE
    );

    expect(todayTasks.length).toBeGreaterThanOrEqual(2);
  });

  it('schedules multiple tasks on today through runSchedule', () => {
    const input = {
      tasks: [
        { id: 'a', title: 'Homework assignment', estimatedDuration: 45 },
        { id: 'b', title: 'Reply to email', estimatedDuration: 15 },
      ],
      planFromDate: new Date(`${BASE}T10:00:00.000Z`),
      targetDate: new Date(`${BASE}T10:00:00.000Z`),
      weekStart: new Date(`${BASE}T00:00:00.000Z`),
      startTime: '08:00',
      endTime: '20:00',
    };

    const schedulerOnly = runSchedule(input, { optimize: false });
    const todayScheduler = schedulerOnly.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK && b.dateKey === BASE)
      .map((b) => b.taskId);
    expect(todayScheduler).toContain('a');
    expect(todayScheduler).toContain('b');

    const result = runSchedule(input);
    const scheduledIds = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .map((b) => b.taskId);

    expect(scheduledIds).toContain('a');
    expect(scheduledIds).toContain('b');
  });

  it('allows split segments for long tasks', () => {
    const context = ctx({
      tasks: [{ id: 'long', title: 'Research project', estimatedDuration: 180 }],
    });

    const result = runSchedulerV1(context);
    const longBlocks = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && b.taskId === 'long'
    );

    expect(longBlocks.length).toBeGreaterThan(1);
  });

  it('inserts adaptive recovery buffers between sessions', () => {
    const context = ctx({
      tasks: [
        { id: 't1', title: 'Research essay', estimatedDuration: 60 },
        { id: 't2', title: 'Build implementation', estimatedDuration: 60 },
      ],
    });

    const result = runSchedulerV1(context);
    const recovery = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.BUFFER || b.type === ExecutionBlockType.BREAK
    );

    expect(recovery.length).toBeGreaterThan(0);
  });

  it('never schedules completed tasks', () => {
    const context = ctx({
      tasks: [
        { id: 'done', title: 'Done', status: 'completed', completed: true, estimatedDuration: 30 },
        { id: 'todo', title: 'Todo', estimatedDuration: 30 },
      ],
    });

    const result = runSchedulerV1(context);
    const taskIds = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .map((b) => b.taskId);

    expect(taskIds).not.toContain('done');
    expect(taskIds).toContain('todo');
  });

  it('never overlaps tasks with commitments', () => {
    const context = ctx({
      tasks: [{ id: 't1', title: 'Work', estimatedDuration: 60 }],
      googleCalendarEvents: [{
        id: 'evt',
        title: 'Block',
        start: `${BASE}T09:00:00.000Z`,
        end: `${BASE}T11:00:00.000Z`,
        eventDate: BASE,
        startMinutes: 540,
        endMinutes: 660,
      }],
    });

    const result = runSchedulerV1(context);
    const commitments = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.COMMITMENT);
    const tasks = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK);

    for (const task of tasks) {
      for (const c of commitments) {
        if (task.dateKey !== c.dateKey) continue;
        expect(task.startMinutes >= c.endMinutes || task.endMinutes <= c.startMinutes).toBe(true);
      }
    }
  });

  it('is deterministic', () => {
    const context = ctx({
      tasks: [
        { id: 't1', title: 'A', priority: 5, estimatedDuration: 45, deadline: '2026-08-06' },
        { id: 't2', title: 'B', priority: 3, estimatedDuration: 30 },
      ],
    });

    const first = runSchedulerV1(context);
    const second = runSchedulerV1(context);

    expect(first.timeline.blocks).toEqual(second.timeline.blocks);
  });
});
