import { describe, expect, it } from 'vitest';

import { DEFAULT_SCHEDULING_CONFIG } from '../config/schedulingConfig.js';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { buildTaskContext } from './buildTaskContext.js';
import { passDayCompaction } from './dayCompaction.js';
import { computeDayShape } from './dayShape.js';
import { optimizeTimeline } from './optimizeTimeline.js';

const DAY_ONE = '2026-08-05';
const DAY_TWO = '2026-08-06';
const MICRO = DEFAULT_SCHEDULING_CONFIG.recovery.micro.minMinutes;

const TASKS = [
  { id: 't1', title: 'Spec', estimatedDuration: 90, priority: 4, projectId: 'p1' },
  { id: 't2', title: 'Build', estimatedDuration: 90, priority: 4, projectId: 'p1' },
  { id: 't3', title: 'Review', estimatedDuration: 60, priority: 3, projectId: 'p2' },
  { id: 't4', title: 'Email', estimatedDuration: 30, priority: 2, projectId: 'p2' },
];

function context() {
  return validateExecutionContext(buildExecutionContext({
    now: new Date(`${DAY_ONE}T07:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: DAY_ONE,
    horizonDays: 2,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '18:00' },
    tasks: TASKS,
    projects: [
      { id: 'p1', name: 'Platform', executionMode: 'independent', taskIds: ['t1', 't2'] },
      { id: 'p2', name: 'Design', executionMode: 'independent', taskIds: ['t3', 't4'] },
    ],
  }));
}

let seq = 0;

const task = (startMinutes, endMinutes, taskId, spec = {}) => {
  seq += 1;
  return {
    id: `b${seq}`,
    type: ExecutionBlockType.TASK,
    dateKey: DAY_ONE,
    isLocked: false,
    source: 'schedulerV1.sessions',
    startMinutes,
    endMinutes,
    taskId,
    projectId: 'p1',
    ...spec,
  };
};

const commitment = (startMinutes, endMinutes) => {
  seq += 1;
  return {
    id: `c${seq}`,
    type: ExecutionBlockType.COMMITMENT,
    dateKey: DAY_ONE,
    isLocked: true,
    source: 'commitment',
    title: 'Meeting',
    startMinutes,
    endMinutes,
  };
};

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

function compact(blocks) {
  const ctx = context();
  return passDayCompaction(timelineOf(blocks), buildTaskContext(ctx.tasks), ctx);
}

/** @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} timeline */
function tasksOn(timeline, dateKey = DAY_ONE) {
  return timeline.blocks
    .filter((b) => b.type === ExecutionBlockType.TASK && b.dateKey === dateKey)
    .sort((a, b) => a.startMinutes - b.startMinutes);
}

describe('passDayCompaction', () => {
  it('pulls a stranded afternoon session forward to close the hole', () => {
    const result = compact([
      task(8 * 60, 9 * 60 + 30, 't1'),
      task(15 * 60, 16 * 60, 't3'),
      task(9 * 60, 10 * 60, 't2', { dateKey: DAY_TWO }),
    ]);

    expect(result.changed).toBe(true);
    expect(result.reasons[0]).toMatch(/close 5h 30m gap/);

    const [first, second] = tasksOn(result.timeline);
    expect(first.startMinutes).toBe(8 * 60);
    expect(second.startMinutes).toBe(first.endMinutes + MICRO);
  });

  it('keeps a micro break between the sessions it pulls together', () => {
    const result = compact([
      task(8 * 60, 9 * 60 + 30, 't1'),
      task(15 * 60, 16 * 60, 't3'),
      task(9 * 60, 10 * 60, 't2', { dateKey: DAY_TWO }),
    ]);

    const blocks = tasksOn(result.timeline);
    for (let i = 1; i < blocks.length; i += 1) {
      expect(blocks[i].startMinutes - blocks[i - 1].endMinutes).toBeGreaterThanOrEqual(MICRO);
    }
  });

  it('moves a batched session as one piece, keeping its tasks back to back', () => {
    const result = compact([
      task(8 * 60, 9 * 60 + 30, 't1'),
      task(15 * 60, 15 * 60 + 60, 't3'),
      task(15 * 60 + 60, 15 * 60 + 90, 't4'),
      task(9 * 60, 10 * 60, 't2', { dateKey: DAY_TWO }),
    ]);

    const [, second, third] = tasksOn(result.timeline);
    expect(second.endMinutes).toBe(third.startMinutes);
    expect(third.endMinutes - second.startMinutes).toBe(90);
  });

  it('stops where a commitment blocks the way instead of overlapping it', () => {
    const result = compact([
      task(8 * 60, 9 * 60 + 30, 't1'),
      commitment(10 * 60, 14 * 60),
      task(16 * 60, 17 * 60, 't3'),
      task(9 * 60, 10 * 60, 't2', { dateKey: DAY_TWO }),
    ]);

    const moved = tasksOn(result.timeline).at(-1);
    expect(moved.startMinutes).toBe(14 * 60);
    expect(moved.endMinutes).toBe(15 * 60);
  });

  it('leaves locked work where the user put it', () => {
    const result = compact([
      task(8 * 60, 9 * 60 + 30, 't1'),
      task(15 * 60, 16 * 60, 't3', { isLocked: true }),
      task(9 * 60, 10 * 60, 't2', { dateKey: DAY_TWO }),
    ]);

    expect(result.changed).toBe(false);
    expect(tasksOn(result.timeline).at(-1).startMinutes).toBe(15 * 60);
  });

  it('leaves a well-shaped day untouched', () => {
    const blocks = [
      task(8 * 60, 9 * 60 + 30, 't1'),
      task(9 * 60 + 45, 11 * 60 + 15, 't2'),
      task(11 * 60 + 30, 12 * 60 + 30, 't3'),
    ];

    const result = compact(blocks);

    expect(result.changed).toBe(false);
    expect(result.timeline.blocks).toBe(blocks);
  });

  it('does not disturb a day whose gap nothing could have filled', () => {
    // No work on any other day, so the hole is this day's shape, not a choice —
    // but compaction can still close it by moving the day's own later session.
    const result = compact([
      task(8 * 60, 9 * 60 + 30, 't1'),
      task(15 * 60, 16 * 60, 't3'),
    ]);

    expect(result.changed).toBe(true);
    expect(tasksOn(result.timeline).at(-1).startMinutes).toBe(9 * 60 + 30 + MICRO);
  });

  it('pulls a late-starting day back toward the start of working hours', () => {
    const result = compact([
      task(15 * 60, 16 * 60 + 30, 't1'),
      task(9 * 60, 10 * 60, 't2', { dateKey: DAY_TWO }),
    ]);

    expect(result.changed).toBe(true);
    expect(tasksOn(result.timeline)[0].startMinutes).toBe(8 * 60);
  });

  it('is accepted end to end when it makes the day measurably better', () => {
    const ctx = context();
    const stranded = timelineOf([
      task(8 * 60, 9 * 60 + 30, 't1'),
      task(9 * 60 + 45, 11 * 60 + 15, 't2'),
      task(16 * 60, 17 * 60, 't3'),
      task(9 * 60, 9 * 60 + 30, 't4', { dateKey: DAY_TWO }),
    ]);

    const result = optimizeTimeline(stranded, {
      tasks: ctx.tasks,
      executionContext: ctx,
    });

    expect(result.score.total).toBeGreaterThan(result.originalScore);

    const shape = computeDayShape({
      timeline: result.timeline,
      dateKey: DAY_ONE,
      taskContext: buildTaskContext(ctx.tasks),
      executionContext: ctx,
    });
    const excessGaps = shape.idleGaps.filter((g) => g.excessMinutes > 0);
    expect(excessGaps.length).toBeLessThanOrEqual(1);
    expect(shape.productiveMinutes).toBeGreaterThanOrEqual(4 * 60);
  });

  it('resolves the day-shape faults it was built to fix', () => {
    const ctx = context();
    const blocks = [
      task(8 * 60, 9 * 60 + 30, 't1'),
      task(16 * 60 + 30, 17 * 60 + 30, 't3'),
      task(9 * 60, 10 * 60, 't2', { dateKey: DAY_TWO }),
    ];
    const taskContext = buildTaskContext(ctx.tasks);

    const before = computeDayShape({
      timeline: timelineOf(blocks),
      dateKey: DAY_ONE,
      taskContext,
      executionContext: ctx,
    });
    expect(before.edgeClustered).toBe(true);
    expect(before.scores.idle).toBeGreaterThan(0);

    const after = computeDayShape({
      timeline: passDayCompaction(timelineOf(blocks), taskContext, ctx).timeline,
      dateKey: DAY_ONE,
      taskContext,
      executionContext: ctx,
    });

    expect(after.edgeClustered).toBe(false);
    expect(after.scores.idle).toBe(0);
    expect(after.scores.continuity).toBeGreaterThanOrEqual(before.scores.continuity);
    expect(after.productiveMinutes).toBe(before.productiveMinutes);
  });
});
