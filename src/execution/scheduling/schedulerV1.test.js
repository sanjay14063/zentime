import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { runSchedulerV1 } from './schedulerV1.js';
import { insertCommitments } from './passes/insertCommitments.js';
import { computeFreeTime } from './passes/computeFreeTime.js';
import { rangesOverlapMinutes } from './utils.js';

const BASE = '2026-08-04';

/** @param {import('./schedulerV1.js').SchedulerV1Result} result */
function extractTaskPlacements(result) {
  return result.timeline.blocks
    .filter((b) => b.type === ExecutionBlockType.TASK)
    .map((b) => ({
      taskId: b.taskId,
      dateKey: b.dateKey,
      startMinutes: b.startMinutes,
      endMinutes: b.endMinutes,
    }));
}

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

describe('runSchedulerV1', () => {
  it('runs all six passes and produces an ExecutionTimeline', () => {
    const context = ctx({
      tasks: [
        { id: 't1', title: 'Write report', priority: 5, estimatedDuration: 60, deadline: BASE },
        { id: 't2', title: 'Email', priority: 3, estimatedDuration: 30 },
      ],
      googleCalendarEvents: [{
        id: 'meet',
        title: 'Meeting',
        start: `${BASE}T12:00:00.000Z`,
        end: `${BASE}T13:00:00.000Z`,
        eventDate: BASE,
        startMinutes: 720,
        endMinutes: 780,
      }],
    });

    const result = runSchedulerV1(context);

    expect(result.version).toBe('1.0.0');
    expect(result.timeline.horizonDays).toBe(7);
    expect(result.timeline.blocks.length).toBeGreaterThan(0);
    expect(result.timeline.days.length).toBe(7);
    expect(result.timeline.blocks.some((b) => b.type === ExecutionBlockType.COMMITMENT)).toBe(true);
    expect(result.timeline.blocks.some((b) => b.type === ExecutionBlockType.TASK)).toBe(true);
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

  it('never duplicates task block ids', () => {
    const context = ctx({
      tasks: [
        { id: 't1', title: 'One', priority: 5, estimatedDuration: 45 },
        { id: 't2', title: 'Two', priority: 4, estimatedDuration: 45 },
        { id: 't3', title: 'Three', priority: 3, estimatedDuration: 45 },
      ],
    });

    const result = runSchedulerV1(context);
    const blockIds = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .map((b) => b.id);

    expect(blockIds.length).toBe(new Set(blockIds).size);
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
        expect(rangesOverlapMinutes(task, c)).toBe(false);
      }
    }
  });

  it('does not schedule before planning start on today', () => {
    const context = ctx({
      tasks: [{ id: 't1', title: 'Now', estimatedDuration: 30 }],
    });

    const result = runSchedulerV1(context);
    const todayTasks = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && b.dateKey === BASE
    );

    const planningStartMinutes = result.context.planningStart?.minutes ?? context.currentTimeMinutes;
    for (const block of todayTasks) {
      expect(block.startMinutes).toBeGreaterThanOrEqual(planningStartMinutes);
    }
  });

  it('defers tasks with unmet dependencies', () => {
    const context = ctx({
      tasks: [
        { id: 'a', title: 'First', estimatedDuration: 30 },
        { id: 'b', title: 'Second', dependsOn: ['a'], estimatedDuration: 30 },
      ],
    });

    const result = runSchedulerV1(context);
    const taskIds = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .map((b) => b.taskId);

    expect(taskIds).toContain('a');
    expect(taskIds).toContain('b');

    const aBlock = result.timeline.blocks.find((b) => b.type === ExecutionBlockType.TASK && b.taskId === 'a');
    const bBlock = result.timeline.blocks.find((b) => b.type === ExecutionBlockType.TASK && b.taskId === 'b');
    const aSort = `${aBlock.dateKey}-${aBlock.startMinutes}`;
    const bSort = `${bBlock.dateKey}-${bBlock.startMinutes}`;
    expect(aSort.localeCompare(bSort)).toBeLessThan(0);
  });

  it('skips blocked tasks', () => {
    const context = ctx({
      tasks: [
        { id: 'a', title: 'First', projectId: 'p1', sortOrder: 1, estimatedDuration: 30 },
        { id: 'b', title: 'Second', projectId: 'p1', sortOrder: 2, estimatedDuration: 30 },
      ],
      projects: [{ id: 'p1', name: 'Seq', executionMode: 'sequential', taskIds: ['a', 'b'] }],
    });

    const result = runSchedulerV1(context);
    const taskIds = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .map((b) => b.taskId);

    expect(taskIds).toContain('a');
    expect(taskIds).not.toContain('b');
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

describe('task placements', () => {
  it('extracts task placements from timeline', () => {
    const context = ctx({
      tasks: [{ id: 't1', title: 'Task', estimatedDuration: 30 }],
    });
    const result = runSchedulerV1(context);
    const placements = extractTaskPlacements(result);

    expect(placements.length).toBeGreaterThan(0);
    expect(placements[0].taskId).toBe('t1');
  });
});

describe('individual passes', () => {
  it('pass 1 inserts commitment blocks', () => {
    const context = ctx({
      googleCalendarEvents: [{
        id: 'e1',
        title: 'Event',
        start: `${BASE}T14:00:00.000Z`,
        end: `${BASE}T15:00:00.000Z`,
        eventDate: BASE,
        startMinutes: 840,
        endMinutes: 900,
      }],
    });

    const { commitmentBlocks } = insertCommitments(context);
    expect(commitmentBlocks).toHaveLength(1);
    expect(commitmentBlocks[0].type).toBe(ExecutionBlockType.COMMITMENT);
    expect(commitmentBlocks[0].isLocked).toBe(true);
  });

  it('pass 2 excludes commitment time from free windows', () => {
    const context = ctx({
      googleCalendarEvents: [{
        id: 'e1',
        title: 'Event',
        start: `${BASE}T12:00:00.000Z`,
        end: `${BASE}T13:00:00.000Z`,
        eventDate: BASE,
        startMinutes: 720,
        endMinutes: 780,
      }],
    });

    const pass1 = insertCommitments(context);
    const pass2 = computeFreeTime(context, pass1.state);
    const windows = pass2.freeWindowsByDay.get(BASE) ?? [];

    for (const window of windows) {
      const overlapsCommitment =
        window.startMinutes < 780 && window.endMinutes > 720;
      expect(overlapsCommitment).toBe(false);
    }
  });
});
