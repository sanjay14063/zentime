import { describe, expect, it } from 'vitest';

import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { buildTaskContext } from './buildTaskContext.js';
import { computeDayShape, computeScheduleShape } from './dayShape.js';
import { computeExpectedExecutionScore } from './expectedExecutionScore.js';

const DAY_ONE = '2026-08-05';
const DAY_TWO = '2026-08-06';
const WORK_END = 18 * 60;

let blockSeq = 0;

/**
 * @param {Object} spec
 */
function block(spec) {
  blockSeq += 1;
  return {
    id: `b${blockSeq}`,
    type: ExecutionBlockType.TASK,
    dateKey: DAY_ONE,
    isLocked: false,
    source: 'schedulerV1.sessions',
    ...spec,
  };
}

const task = (startMinutes, endMinutes, spec = {}) => block({
  startMinutes,
  endMinutes,
  taskId: spec.taskId ?? 't1',
  projectId: spec.projectId ?? 'p1',
  ...spec,
});

const breakBlock = (startMinutes, endMinutes) => block({
  type: ExecutionBlockType.BUFFER,
  isLocked: true,
  startMinutes,
  endMinutes,
  recoveryKind: 'micro',
});

/**
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} blocks
 */
function timelineOf(blocks) {
  return {
    planFromDate: DAY_ONE,
    horizonDays: 2,
    blocks,
    days: [DAY_ONE, DAY_TWO].map((dateKey) => ({
      dateKey,
      blocks: blocks.filter((b) => b.dateKey === dateKey),
      totalScheduledMinutes: 0,
    })),
  };
}

/**
 * @param {Array<Record<string, unknown>>} tasks
 */
function contextFor(tasks) {
  return validateExecutionContext(buildExecutionContext({
    now: new Date(`${DAY_ONE}T07:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: DAY_ONE,
    horizonDays: 2,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '18:00' },
    tasks,
    projects: [
      { id: 'p1', name: 'Platform', executionMode: 'independent', taskIds: [] },
      { id: 'p2', name: 'Design', executionMode: 'independent', taskIds: [] },
    ],
  }));
}

/**
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} blocks
 * @param {Array<Record<string, unknown>>} tasks
 */
function scoreSchedule(blocks, tasks) {
  const context = contextFor(tasks);
  return computeExpectedExecutionScore(timelineOf(blocks), {
    taskContext: buildTaskContext(context.tasks),
    executionContext: context,
    planFromDate: DAY_ONE,
  });
}

describe('capacity utilization objective', () => {
  const productiveTasks = [
    { id: 't1', title: 'Spec', estimatedDuration: 90, priority: 5, projectId: 'p1', energy: 'high' },
    { id: 't2', title: 'Build', estimatedDuration: 90, priority: 4, projectId: 'p1', energy: 'high' },
    { id: 't3', title: 'Review', estimatedDuration: 60, priority: 3, projectId: 'p2', energy: 'medium' },
  ];

  const threeTasksWithRecovery = [
    task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
    breakBlock(9 * 60 + 30, 9 * 60 + 45),
    task(9 * 60 + 45, 11 * 60 + 15, { taskId: 't2' }),
    breakBlock(11 * 60 + 15, 11 * 60 + 45),
    task(11 * 60 + 45, 12 * 60 + 45, { taskId: 't3' }),
  ];

  it('prefers three tasks with recovery over two tasks with a large unexplained gap', () => {
    const sparse = [
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      breakBlock(9 * 60 + 30, 9 * 60 + 45),
      task(9 * 60 + 45, 11 * 60 + 15, { taskId: 't2' }),
      task(16 * 60, 17 * 60, { taskId: 't3' }),
      task(9 * 60, 9 * 60 + 30, { taskId: 't3', dateKey: DAY_TWO }),
    ];

    const dense = scoreSchedule(threeTasksWithRecovery, productiveTasks);
    const sparseScore = scoreSchedule(sparse, productiveTasks);

    expect(dense.totalScore).toBeGreaterThan(sparseScore.totalScore);
    expect(sparseScore.breakdown.find((b) => b.key === 'idleFragmentation')?.rawScore ?? 0)
      .toBeGreaterThan(dense.breakdown.find((b) => b.key === 'idleFragmentation')?.rawScore ?? 0);
  });

  it('preserves recovery — a crammed day does not beat a well-recovered day', () => {
    const crammed = [
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      task(9 * 60 + 30, 11 * 60, { taskId: 't2' }),
      task(11 * 60, 12 * 60, { taskId: 't3' }),
    ];

    const recovered = scoreSchedule(threeTasksWithRecovery, productiveTasks);
    const crammedScore = scoreSchedule(crammed, productiveTasks);

    expect(recovered.totalScore).toBeGreaterThan(crammedScore.totalScore);
    expect(
      recovered.breakdown.find((b) => b.key === 'recovery')?.rawScore ?? 0
    ).toBeGreaterThan(
      crammedScore.breakdown.find((b) => b.key === 'recovery')?.rawScore ?? 0
    );
  });

  it('rejects overloaded schedules relative to sustainable recovery', () => {
    const tasks = [
      { id: 'h1', title: 'Heavy 1', estimatedDuration: 120, priority: 4, projectId: 'p1', energy: 'high' },
      { id: 'h2', title: 'Heavy 2', estimatedDuration: 120, priority: 4, projectId: 'p1', energy: 'high' },
      { id: 'h3', title: 'Heavy 3', estimatedDuration: 120, priority: 4, projectId: 'p1', energy: 'high' },
      { id: 'h4', title: 'Heavy 4', estimatedDuration: 120, priority: 4, projectId: 'p1', energy: 'high' },
      { id: 'h5', title: 'Heavy 5', estimatedDuration: 120, priority: 4, projectId: 'p1', energy: 'high' },
    ];

    const overloaded = [
      task(8 * 60, 10 * 60, { taskId: 'h1' }),
      task(10 * 60, 12 * 60, { taskId: 'h2' }),
      task(12 * 60, 14 * 60, { taskId: 'h3' }),
      task(14 * 60, 16 * 60, { taskId: 'h4' }),
      task(16 * 60, WORK_END, { taskId: 'h5' }),
    ];

    const balanced = [
      task(8 * 60, 10 * 60, { taskId: 'h1' }),
      breakBlock(10 * 60, 10 * 60 + 15),
      task(10 * 60 + 15, 12 * 60 + 15, { taskId: 'h2' }),
      breakBlock(12 * 60 + 15, 12 * 60 + 45),
      task(12 * 60 + 45, 14 * 60 + 45, { taskId: 'h3' }),
      breakBlock(14 * 60 + 45, 15 * 60),
      task(15 * 60, 17 * 60, { taskId: 'h4' }),
    ];

    const overloadedScore = scoreSchedule(overloaded, tasks);
    const balancedScore = scoreSchedule(balanced, tasks);

    expect(balancedScore.totalScore).toBeGreaterThan(overloadedScore.totalScore);
    expect(
      balancedScore.breakdown.find((b) => b.key === 'recovery')?.rawScore ?? 0
    ).toBeGreaterThan(
      overloadedScore.breakdown.find((b) => b.key === 'recovery')?.rawScore ?? 0
    );
  });

  it('does not reward filling empty capacity with low-value filler tasks', () => {
    const tasks = [
      { id: 'core', title: 'Core work', estimatedDuration: 90, priority: 5, projectId: 'p1', energy: 'high' },
      { id: 'filler', title: 'Low value admin', estimatedDuration: 15, priority: 1, projectId: 'p2', energy: 'low' },
    ];

    const focused = [
      task(8 * 60, 9 * 60 + 30, { taskId: 'core' }),
      breakBlock(9 * 60 + 30, 9 * 60 + 45),
    ];

    const padded = [
      task(8 * 60, 9 * 60 + 30, { taskId: 'core' }),
      breakBlock(9 * 60 + 30, 9 * 60 + 45),
      task(9 * 60 + 45, 10 * 60, { taskId: 'filler' }),
    ];

    const focusedScore = scoreSchedule(focused, tasks);
    const paddedScore = scoreSchedule(padded, tasks);

    expect(paddedScore.totalScore).toBeLessThanOrEqual(focusedScore.totalScore + 2);
  });

  it('keeps high-priority tasks ahead of low-priority work in work value', () => {
    const tasks = [
      { id: 'important', title: 'Important', estimatedDuration: 90, priority: 5, projectId: 'p1', dueDate: DAY_ONE },
      { id: 'minor-a', title: 'Minor A', estimatedDuration: 45, priority: 1, projectId: 'p2', energy: 'low' },
      { id: 'minor-b', title: 'Minor B', estimatedDuration: 45, priority: 1, projectId: 'p2', energy: 'low' },
    ];

    const priorityFirst = [
      task(8 * 60, 9 * 60 + 30, { taskId: 'important' }),
      breakBlock(9 * 60 + 30, 9 * 60 + 45),
      task(9 * 60 + 45, 10 * 60 + 30, { taskId: 'minor-a' }),
      breakBlock(10 * 60 + 30, 10 * 60 + 45),
      task(10 * 60 + 45, 11 * 60 + 30, { taskId: 'minor-b' }),
    ];

    const priorityLate = [
      task(8 * 60, 8 * 60 + 45, { taskId: 'minor-a' }),
      breakBlock(8 * 60 + 45, 9 * 60),
      task(9 * 60, 9 * 60 + 45, { taskId: 'minor-b' }),
      breakBlock(9 * 60 + 45, 10 * 60),
      task(8 * 60, 9 * 60 + 30, { taskId: 'important', dateKey: DAY_TWO }),
    ];

    const early = scoreSchedule(priorityFirst, tasks);
    const late = scoreSchedule(priorityLate, tasks);

    expect(early.totalScore).toBeGreaterThan(late.totalScore);
    expect(early.breakdown.find((b) => b.key === 'deadlineProgress')?.rawScore ?? 0)
      .toBeGreaterThan(late.breakdown.find((b) => b.key === 'deadlineProgress')?.rawScore ?? 0);
  });

  it('does not defer deadline-sensitive work unnecessarily', () => {
    const tasks = [
      { id: 'due', title: 'Due soon', estimatedDuration: 60, priority: 5, projectId: 'p1', dueDate: DAY_ONE },
      { id: 'open', title: 'Open work', estimatedDuration: 60, priority: 3, projectId: 'p2' },
    ];

    const onTime = [
      task(8 * 60, 9 * 60, { taskId: 'due' }),
      breakBlock(9 * 60, 9 * 60 + 15),
      task(9 * 60 + 15, 10 * 60 + 15, { taskId: 'open' }),
    ];

    const deferred = [
      task(8 * 60, 9 * 60, { taskId: 'open' }),
      breakBlock(9 * 60, 9 * 60 + 15),
      task(15 * 60, 16 * 60, { taskId: 'due' }),
    ];

    expect(scoreSchedule(onTime, tasks).totalScore)
      .toBeGreaterThan(scoreSchedule(deferred, tasks).totalScore);
  });

  it('does not penalize trailing idle when the day finished early', () => {
    const tasks = [{ id: 't1', title: 'Focused', estimatedDuration: 90, priority: 4, projectId: 'p1' }];
    const shape = computeDayShape({
      timeline: timelineOf([
        task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
        task(9 * 60, 9 * 60 + 30, { taskId: 't2', dateKey: DAY_TWO }),
      ]),
      dateKey: DAY_ONE,
      taskContext: buildTaskContext(contextFor(tasks).tasks),
      executionContext: contextFor(tasks),
    });

    expect(shape.trailingIdleMinutes).toBeGreaterThan(60);
    expect(shape.scores.capacityUtilization).toBeNull();
  });

  it('does not penalize recovery-sized interior gaps', () => {
    const tasks = [
      { id: 't1', title: 'One', estimatedDuration: 90, priority: 4, projectId: 'p1' },
      { id: 't2', title: 'Two', estimatedDuration: 90, priority: 4, projectId: 'p1' },
      { id: 't3', title: 'Short', estimatedDuration: 30, priority: 3, projectId: 'p2' },
    ];

    const shape = computeDayShape({
      timeline: timelineOf([
        task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
        breakBlock(9 * 60 + 30, 9 * 60 + 45),
        task(9 * 60 + 45, 11 * 60 + 15, { taskId: 't2' }),
        task(9 * 60, 9 * 60 + 30, { taskId: 't3', dateKey: DAY_TWO }),
      ]),
      dateKey: DAY_ONE,
      taskContext: buildTaskContext(contextFor(tasks).tasks),
      executionContext: contextFor(tasks),
    });

    expect(shape.scores.breakQuality).toBeGreaterThan(50);
    expect(shape.scores.capacityUtilization ?? 0).toBeLessThan(30);
  });

  it('exposes capacity underutilization in the EES breakdown', () => {
    const ees = scoreSchedule(threeTasksWithRecovery, productiveTasks);
    expect(ees.breakdown.some((b) => b.key === 'capacityUnderutilization')).toBe(true);
  });
});

describe('schedule shape capacity signals', () => {
  it('aggregates capacity utilization across the horizon', () => {
    const tasks = [
      { id: 't1', title: 'Work', estimatedDuration: 90, priority: 4, projectId: 'p1' },
      { id: 't2', title: 'More', estimatedDuration: 60, priority: 3, projectId: 'p2' },
    ];
    const context = contextFor(tasks);
    const shape = computeScheduleShape(
      timelineOf([
        task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
        task(16 * 60, 17 * 60, { taskId: 't2' }),
        task(9 * 60, 9 * 60 + 30, { taskId: 't2', dateKey: DAY_TWO }),
      ]),
      { taskContext: buildTaskContext(context.tasks), executionContext: context },
    );

    const day = shape.days.find((d) => d.dateKey === DAY_ONE);
    expect(day?.scores.capacityUtilization).toBeGreaterThan(0);
    expect(day?.couldFitMoreWork).toBe(true);
  });
});
