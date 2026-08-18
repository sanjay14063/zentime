import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { runSchedulerV1 } from '../scheduling/schedulerV1.js';
import {
  computeExpectedExecutionScore,
  explainEESDelta,
  EES_WEIGHTS,
} from './expectedExecutionScore.js';
import { buildTaskContext } from './buildTaskContext.js';

const BASE = '2026-08-04';

function makeSchedule(overrides = {}) {
  const context = validateExecutionContext(buildExecutionContext({
    now: new Date(`${BASE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', bufferMinutes: 10 },
    tasks: [
      { id: 't1', title: 'Alpha', priority: 5, estimatedDuration: 60, projectId: 'p1', dueDate: '2026-08-08' },
      { id: 't2', title: 'Quick email', priority: 3, estimatedDuration: 15, projectId: 'p2', energy: 'low' },
      { id: 't3', title: 'Research thesis', priority: 5, estimatedDuration: 90, projectId: 'p1', energy: 'high' },
      { id: 't4', title: 'Beta', priority: 4, estimatedDuration: 45, projectId: 'p2', dependsOn: ['t1'] },
    ],
    projects: [
      { id: 'p1', name: 'A', executionMode: 'independent', taskIds: ['t1', 't3'] },
      { id: 'p2', name: 'B', executionMode: 'independent', taskIds: ['t2', 't4'] },
    ],
    ...overrides,
  }));

  const schedule = runSchedulerV1(context).timeline;
  const taskContext = buildTaskContext(context.tasks);
  return { context, schedule, taskContext };
}

describe('Expected Execution Score (EES)', () => {
  it('documents component weights', () => {
    const { penalties, ...rewards } = EES_WEIGHTS;

    const rewardSum = Object.values(rewards).reduce((s, w) => s + w, 0);
    const penaltySum = Object.values(penalties).reduce((s, w) => s + w, 0);

    expect(rewardSum).toBeCloseTo(0.95, 5);
    expect(penaltySum).toBeCloseTo(0.20, 5);
  });

  it('scores the day-level dimensions the optimizer reasons about', () => {
    const { schedule, taskContext, context } = makeSchedule();
    const ees = computeExpectedExecutionScore(schedule, {
      taskContext,
      executionContext: context,
      planFromDate: BASE,
    });

    const keys = ees.breakdown.map((b) => b.key);
    expect(keys).toEqual(expect.arrayContaining([
      'executionDensity',
      'sessionContinuity',
      'breakQuality',
      'recovery',
      'deadlineProgress',
      'contextSwitching',
      'idleFragmentation',
      'isolation',
    ]));
  });

  it('returns totalScore and breakdown for a schedule', () => {
    const { schedule, taskContext, context } = makeSchedule();
    const ees = computeExpectedExecutionScore(schedule, {
      taskContext,
      executionContext: context,
      planFromDate: BASE,
    });

    const rewardKeys = Object.keys(EES_WEIGHTS).filter((k) => k !== 'penalties');
    const penaltyKeys = Object.keys(EES_WEIGHTS.penalties);

    expect(ees.totalScore).toBeGreaterThanOrEqual(0);
    expect(ees.totalScore).toBeLessThanOrEqual(100);
    expect(ees.breakdown.length).toBe(rewardKeys.length + penaltyKeys.length);
    expect(ees.rewardSubtotal).toBeGreaterThan(0);
    expect(ees.breakdown.filter((b) => b.kind === 'reward')).toHaveLength(rewardKeys.length);
    expect(ees.breakdown.filter((b) => b.kind === 'penalty')).toHaveLength(penaltyKeys.length);

    const contribSum = ees.breakdown.reduce((s, b) => s + b.contribution, 0);
    expect(contribSum).toBeCloseTo(ees.totalScore, 1);
  });

  it('exposes the day measurements the score was derived from', () => {
    const { schedule, taskContext, context } = makeSchedule();
    const ees = computeExpectedExecutionScore(schedule, {
      taskContext,
      executionContext: context,
      planFromDate: BASE,
    });

    expect(ees.shape.days).toHaveLength(schedule.days.length);
    expect(ees.shape.productiveMinutes).toBeGreaterThan(0);
    expect(ees.shape.availableMinutes).toBeGreaterThan(ees.shape.productiveMinutes);
  });

  it('is deterministic', () => {
    const { schedule, taskContext } = makeSchedule();
    const a = computeExpectedExecutionScore(schedule, { taskContext });
    const b = computeExpectedExecutionScore(schedule, { taskContext });
    expect(a.totalScore).toBe(b.totalScore);
    expect(a.breakdown.map((x) => x.contribution)).toEqual(b.breakdown.map((x) => x.contribution));
  });

  it('explainEESDelta produces human-readable reasons', () => {
    const { schedule, taskContext } = makeSchedule();
    const before = computeExpectedExecutionScore(schedule, { taskContext });
    const after = {
      ...before,
      totalScore: before.totalScore + 1.5,
      breakdown: before.breakdown.map((b) =>
        b.key === 'imbalance'
          ? { ...b, rawScore: Math.max(0, b.rawScore - 20), contribution: b.contribution + 1.4 }
          : b
      ),
      penaltyTotal: Math.max(0, before.penaltyTotal - 1.4),
    };

    const reasons = explainEESDelta(before, after, ['Moved task to Thursday']);
    expect(reasons.some((r) => r.includes('Expected Execution Score') || r.includes('variance') || r.includes('Thursday'))).toBe(true);
  });

  it('rewards peak-aligned high-energy placements over misaligned ones', () => {
    const { schedule, taskContext, context } = makeSchedule({
      preferences: { peakHourRanges: ['14:00-17:00'] },
    });

    const aligned = computeExpectedExecutionScore(schedule, {
      taskContext,
      executionContext: context,
      planFromDate: BASE,
    });

    const misalignedBlocks = schedule.blocks.map((block) => {
      if (block.type !== 'TASK' || block.taskId !== 't3') return block;
      return { ...block, startMinutes: 1140, endMinutes: 1230 };
    });
    const misalignedSchedule = { ...schedule, blocks: misalignedBlocks };

    const misaligned = computeExpectedExecutionScore(misalignedSchedule, {
      taskContext,
      executionContext: context,
      planFromDate: BASE,
    });

    const alignedEnergy = aligned.breakdown.find((b) => b.key === 'energyAlignment');
    const misalignedEnergy = misaligned.breakdown.find((b) => b.key === 'energyAlignment');
    expect(alignedEnergy?.rawScore ?? 0).toBeGreaterThan(misalignedEnergy?.rawScore ?? 0);
  });
});
