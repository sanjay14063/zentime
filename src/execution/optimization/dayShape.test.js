import { describe, expect, it } from 'vitest';

import { DEFAULT_SCHEDULING_CONFIG } from '../config/schedulingConfig.js';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { buildTaskContext } from './buildTaskContext.js';
import { computeDayShape, computeScheduleShape } from './dayShape.js';
import { computeExpectedExecutionScore } from './expectedExecutionScore.js';

const DAY_ONE = '2026-08-05';
const DAY_TWO = '2026-08-06';

const WORK_START = 8 * 60;
const WORK_END = 18 * 60;

const { recovery: RECOVERY, day: DAY_POLICY } = DEFAULT_SCHEDULING_CONFIG;

/**
 * Minimal execution context — enough for capacity, working hours and task meta.
 *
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

let blockSeq = 0;

/**
 * @param {Object} spec
 * @returns {import('../models/ExecutionBlock.ts').ExecutionBlock}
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

const commitment = (startMinutes, endMinutes, dateKey = DAY_ONE) => block({
  type: ExecutionBlockType.COMMITMENT,
  isLocked: true,
  dateKey,
  startMinutes,
  endMinutes,
  title: 'Meeting',
});

const breakBlock = (startMinutes, endMinutes, dateKey = DAY_ONE) => block({
  type: ExecutionBlockType.BUFFER,
  isLocked: true,
  dateKey,
  startMinutes,
  endMinutes,
  recoveryKind: 'micro',
});

/**
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} blocks
 */
function timelineOf(blocks, dateKeys = [DAY_ONE, DAY_TWO]) {
  return {
    planFromDate: DAY_ONE,
    horizonDays: dateKeys.length,
    blocks,
    days: dateKeys.map((dateKey) => ({
      dateKey,
      blocks: blocks.filter((b) => b.dateKey === dateKey),
      totalScheduledMinutes: 0,
    })),
  };
}

/**
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} blocks
 * @param {string} [dateKey]
 */
function shapeOf(blocks, dateKey = DAY_ONE, tasks = [{ id: 't1', title: 'Work', estimatedDuration: 60 }]) {
  const context = contextFor(tasks);
  const timeline = timelineOf(blocks);
  return computeDayShape({
    timeline,
    dateKey,
    taskContext: buildTaskContext(context.tasks),
    executionContext: context,
  });
}

describe('day shape: productive and available minutes', () => {
  it('measures work against the free time the day actually had', () => {
    const shape = shapeOf([
      commitment(9 * 60, 10 * 60),
      task(10 * 60, 11 * 60 + 30),
    ]);

    expect(shape.commitmentMinutes).toBe(60);
    expect(shape.availableMinutes).toBe((WORK_END - WORK_START) - 60);
    expect(shape.productiveMinutes).toBe(90);
    expect(shape.utilization).toBeCloseTo(90 / shape.availableMinutes, 5);
    expect(shape.sustainableTargetMinutes).toBeGreaterThan(0);
  });

  it('reads density against sustainable capacity, not raw free time', () => {
    const light = shapeOf([task(8 * 60, 9 * 60)]);
    const full = shapeOf([
      task(8 * 60, 9 * 60 + 30),
      breakBlock(9 * 60 + 30, 9 * 60 + 45),
      task(9 * 60 + 45, 11 * 60 + 15),
      breakBlock(11 * 60 + 15, 11 * 60 + 45),
      task(11 * 60 + 45, 13 * 60 + 15),
    ]);

    expect(full.scores.density).toBeGreaterThan(light.scores.density);
    expect(full.scores.density).toBeLessThanOrEqual(100);
  });

  it('counts time after the last task as finishing early, not as a hole', () => {
    const shape = shapeOf([task(8 * 60, 10 * 60)]);

    expect(shape.trailingIdleMinutes).toBeGreaterThan(0);
    expect(shape.interiorIdleMinutes).toBe(0);
    expect(shape.idleGaps).toHaveLength(0);
  });
});

describe('day shape: session continuity', () => {
  it('prefers consolidated work over the same minutes scattered', () => {
    const consolidated = shapeOf([
      task(8 * 60, 9 * 60 + 30),
      breakBlock(9 * 60 + 30, 9 * 60 + 45),
      task(9 * 60 + 45, 11 * 60 + 15),
    ]);

    const scattered = shapeOf([
      task(8 * 60, 8 * 60 + 30),
      task(9 * 60, 9 * 60 + 30),
      task(10 * 60, 10 * 60 + 30),
      task(11 * 60, 11 * 60 + 30),
      task(12 * 60, 12 * 60 + 30),
      task(13 * 60, 13 * 60 + 30),
    ]);

    expect(consolidated.productiveMinutes).toBe(scattered.productiveMinutes);
    expect(consolidated.scores.continuity).toBeGreaterThan(scattered.scores.continuity);
  });

  it('does not fault a light day for having only one short session', () => {
    const shape = shapeOf([task(8 * 60, 8 * 60 + 45)]);
    expect(shape.scores.continuity).toBe(100);
  });
});

describe('day shape: break quality and recovery', () => {
  it('rewards sessions separated by a real break over sessions run together', () => {
    const spaced = shapeOf([
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      breakBlock(9 * 60 + 30, 9 * 60 + 45),
      task(9 * 60 + 45, 11 * 60 + 15, { taskId: 't2' }),
    ]);

    const crammed = shapeOf([
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      breakBlock(9 * 60 + 30, 9 * 60 + 35),
      task(9 * 60 + 35, 11 * 60 + 5, { taskId: 't2' }),
    ]);

    expect(spaced.scores.breakQuality).toBeGreaterThan(crammed.scores.breakQuality);
    expect(spaced.scores.recovery).toBeGreaterThan(crammed.scores.recovery);
  });

  it('expects more recovery as the day accumulates focus', () => {
    const shape = shapeOf([
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      task(9 * 60 + 45, 11 * 60 + 15, { taskId: 't2' }),
      task(11 * 60 + 30, 13 * 60, { taskId: 't3' }),
    ]);

    expect(shape.deepSessions).toBe(3);
    expect(shape.expectedRecoveryMinutes)
      .toBeGreaterThan(2 * RECOVERY.micro.minMinutes);
    // Nothing is booked as recovery, so the day reads as under-rested.
    expect(shape.scores.recovery).toBe(0);
  });

  it('has no opinion on breaks when the day holds a single session', () => {
    const shape = shapeOf([task(8 * 60, 9 * 60 + 30)]);
    expect(shape.scores.breakQuality).toBeNull();
  });
});

describe('day shape: idle gaps', () => {
  it('reports a long hole between sessions, and flags it avoidable', () => {
    const shape = shapeOf([
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      task(14 * 60, 15 * 60, { taskId: 't2' }),
      // Short work parked on another day would fit inside the hole.
      task(9 * 60, 9 * 60 + 30, { taskId: 't3', dateKey: DAY_TWO }),
    ]);

    expect(shape.idleGaps).toHaveLength(1);
    expect(shape.idleGaps[0].minutes).toBe(4 * 60 + 30);
    expect(shape.idleGaps[0].excessMinutes).toBeGreaterThan(0);
    expect(shape.idleGaps[0].avoidable).toBe(true);
    expect(shape.scores.idle).toBeGreaterThan(50);
  });

  it('does not fault a hole nothing in the plan could fill', () => {
    const shape = shapeOf([
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      task(14 * 60, 15 * 60, { taskId: 't2' }),
    ]);

    expect(shape.idleGaps[0].avoidable).toBe(false);
    expect(shape.scores.idle).toBe(0);
  });

  it('treats a gap within a recovery band as a break rather than a hole', () => {
    const shape = shapeOf([
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      task(10 * 60, 11 * 60 + 30, { taskId: 't2' }),
      task(9 * 60, 9 * 60 + 15, { taskId: 't3', dateKey: DAY_TWO }),
    ]);

    expect(shape.idleGaps[0].minutes).toBe(30);
    expect(shape.idleGaps[0].excessMinutes).toBe(0);
    expect(shape.scores.idle).toBe(0);
  });

  it('penalises work that starts hours into the day when it need not', () => {
    const late = shapeOf([
      task(15 * 60, 16 * 60 + 30, { taskId: 't1' }),
      task(9 * 60, 9 * 60 + 30, { taskId: 't2', dateKey: DAY_TWO }),
    ]);

    expect(late.leadingIdleMinutes).toBe(7 * 60);
    expect(late.scores.idle).toBeGreaterThan(0);
  });
});

describe('day shape: isolated work and day edges', () => {
  it('flags a lone short task on a day with room for more', () => {
    const shape = shapeOf([
      task(13 * 60, 13 * 60 + 20, { taskId: 't1' }),
      task(9 * 60, 10 * 60, { taskId: 't2', dateKey: DAY_TWO }),
    ]);

    expect(shape.loneSmallDay).toBe(true);
    expect(shape.scores.isolation).toBeGreaterThan(0);
  });

  it('does not flag a short task wedged between commitments', () => {
    const shape = shapeOf([
      commitment(8 * 60, 13 * 60),
      task(13 * 60, 13 * 60 + 20, { taskId: 't1' }),
      commitment(13 * 60 + 20, WORK_END),
      task(9 * 60, 10 * 60, { taskId: 't2', dateKey: DAY_TWO }),
    ]);

    expect(shape.isolatedSessionCount).toBe(0);
    expect(shape.loneSmallDay).toBe(false);
    expect(shape.scores.isolation).toBe(0);
  });

  it('flags work pushed to both ends with a hollow middle', () => {
    const shape = shapeOf([
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      task(16 * 60 + 30, WORK_END, { taskId: 't2' }),
      task(9 * 60, 9 * 60 + 30, { taskId: 't3', dateKey: DAY_TWO }),
    ]);

    expect(shape.edgeClustered).toBe(true);
    expect(shape.edgeClusteringForced).toBe(false);
    expect(shape.scores.isolation).toBeGreaterThan(50);
  });

  it('accepts edge clustering when a commitment owns the middle of the day', () => {
    const shape = shapeOf([
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      commitment(10 * 60, 16 * 60),
      task(16 * 60 + 30, WORK_END, { taskId: 't2' }),
    ]);

    expect(shape.edgeClustered).toBe(true);
    expect(shape.edgeClusteringForced).toBe(true);
    expect(shape.scores.isolation).toBe(0);
  });
});

describe('day shape: project variety and context switching', () => {
  it('prefers a couple of coherent projects over churn', () => {
    const coherent = shapeOf([
      task(8 * 60, 9 * 60, { taskId: 't1', projectId: 'p1' }),
      task(9 * 60, 10 * 60, { taskId: 't2', projectId: 'p1' }),
      task(10 * 60 + 15, 11 * 60, { taskId: 't3', projectId: 'p2' }),
    ]);

    const churning = shapeOf([
      task(8 * 60, 9 * 60, { taskId: 't1', projectId: 'p1' }),
      task(9 * 60, 10 * 60, { taskId: 't2', projectId: 'p2' }),
      task(10 * 60 + 15, 11 * 60, { taskId: 't3', projectId: 'p1' }),
    ]);

    expect(coherent.projectCount).toBe(churning.projectCount);
    expect(coherent.contextSwitchRatio).toBeLessThan(churning.contextSwitchRatio);
    expect(coherent.scores.contextSwitching).toBeLessThan(churning.scores.contextSwitching);
  });
});

describe('schedule shape', () => {
  it('aggregates the horizon and skips days that express nothing', () => {
    const context = contextFor([{ id: 't1', title: 'Work', estimatedDuration: 90 }]);
    const shape = computeScheduleShape(
      timelineOf([task(8 * 60, 9 * 60 + 30, { taskId: 't1' })]),
      { taskContext: buildTaskContext(context.tasks), executionContext: context }
    );

    expect(shape.days).toHaveLength(2);
    expect(shape.activeDays).toBe(1);
    expect(shape.productiveMinutes).toBe(90);
    expect(shape.days[1].scores.continuity).toBeNull();
  });
});

describe('Expected Execution prefers better-shaped days', () => {
  const tasks = [
    { id: 't1', title: 'Spec', estimatedDuration: 90, priority: 4, projectId: 'p1' },
    { id: 't2', title: 'Build', estimatedDuration: 90, priority: 4, projectId: 'p1' },
    { id: 't3', title: 'Review', estimatedDuration: 60, priority: 3, projectId: 'p2' },
  ];

  const score = (blocks) => {
    const context = contextFor(tasks);
    return computeExpectedExecutionScore(timelineOf(blocks), {
      taskContext: buildTaskContext(context.tasks),
      executionContext: context,
      planFromDate: DAY_ONE,
    });
  };

  const compact = [
    task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
    breakBlock(9 * 60 + 30, 9 * 60 + 45),
    task(9 * 60 + 45, 11 * 60 + 15, { taskId: 't2' }),
    breakBlock(11 * 60 + 15, 11 * 60 + 45),
    task(11 * 60 + 45, 12 * 60 + 45, { taskId: 't3' }),
  ];

  const holed = [
    task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
    breakBlock(9 * 60 + 30, 9 * 60 + 45),
    task(9 * 60 + 45, 11 * 60 + 15, { taskId: 't2' }),
    task(16 * 60, 17 * 60, { taskId: 't3' }),
  ];

  it('ranks a compact day above the same work either side of a hole', () => {
    expect(score(compact).totalScore).toBeGreaterThan(score(holed).totalScore);
  });

  it('ranks a compact day above the same work split across two days', () => {
    const split = [
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      breakBlock(9 * 60 + 30, 9 * 60 + 45),
      task(9 * 60 + 45, 11 * 60 + 15, { taskId: 't2' }),
      task(13 * 60, 14 * 60, { taskId: 't3', dateKey: DAY_TWO }),
    ];

    expect(score(compact).totalScore).toBeGreaterThan(score(split).totalScore);
  });

  it('does not buy density by removing recovery', () => {
    const noBreaks = [
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      task(9 * 60 + 30, 11 * 60, { taskId: 't2' }),
      task(11 * 60, 12 * 60, { taskId: 't3' }),
    ];

    const compactScore = score(compact);
    const crammedScore = score(noBreaks);

    const density = (result) => result.breakdown.find((b) => b.key === 'executionDensity').rawScore;

    // The crammed day is denser in raw minutes per hour…
    expect(density(crammedScore)).toBeGreaterThanOrEqual(density(compactScore));
    // …and still loses, because it bought that density with the day's recovery.
    expect(crammedScore.totalScore).toBeLessThan(compactScore.totalScore);
  });

  it('ranks work done earlier above the same work done later', () => {
    const later = compact.map((b) => (
      b.type === ExecutionBlockType.TASK ? { ...b, dateKey: DAY_TWO } : b
    ));

    expect(score(compact).totalScore).toBeGreaterThan(score(later).totalScore);
  });

  it('leaves the idle penalty at zero when the shape was forced', () => {
    const forced = [
      commitment(9 * 60 + 45, 16 * 60),
      task(8 * 60, 9 * 60 + 30, { taskId: 't1' }),
      task(16 * 60, 17 * 60 + 30, { taskId: 't2' }),
      task(17 * 60 + 45, WORK_END + 45, { taskId: 't3' }),
    ];

    const penalty = score(forced).breakdown.find((b) => b.key === 'idleFragmentation');
    expect(penalty.rawScore).toBe(0);
  });
});

describe('day policy is configurable', () => {
  it('reads the idle-gap threshold from the scheduling config', () => {
    const context = contextFor([{ id: 't1', title: 'Work', estimatedDuration: 60 }]);
    const blocks = [
      task(8 * 60, 9 * 60, { taskId: 't1' }),
      task(11 * 60, 12 * 60, { taskId: 't2' }),
      task(9 * 60, 9 * 60 + 30, { taskId: 't3', dateKey: DAY_TWO }),
    ];

    const strict = computeDayShape({
      timeline: timelineOf(blocks),
      dateKey: DAY_ONE,
      taskContext: buildTaskContext(context.tasks),
      executionContext: {
        ...context,
        schedulingConfig: { day: { maxIdleGapMinutes: 60 } },
      },
    });

    const lenient = computeDayShape({
      timeline: timelineOf(blocks),
      dateKey: DAY_ONE,
      taskContext: buildTaskContext(context.tasks),
      executionContext: {
        ...context,
        schedulingConfig: { day: { maxIdleGapMinutes: 8 * 60 } },
      },
    });

    expect(strict.scores.idle).toBeGreaterThan(lenient.scores.idle);
    expect(DAY_POLICY.maxIdleGapMinutes).toBe(DEFAULT_SCHEDULING_CONFIG.day.maxIdleGapMinutes);
    expect(DAY_POLICY.maxIdleGapMinutes).toBe(90);
  });
});
