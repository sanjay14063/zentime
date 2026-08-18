import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { runSchedulerV1 } from '../scheduling/schedulerV1.js';
import {
  OPTIMIZATION_OBJECTIVE,
  OPTIMIZATION_OBJECTIVE_LABEL,
  REWARD_DIMENSIONS,
  CONSTRAINT_DIMENSIONS,
  REWARD_KEYS,
  CONSTRAINT_KEYS,
  totalWeightForKind,
} from './objective.js';
import { scoreExpectedExecution } from './scoreExpectedExecution.js';
import { scoreTimeline } from './scoreTimeline.js';

const BASE = '2026-08-04';

function makeTimeline() {
  const context = validateExecutionContext(buildExecutionContext({
    now: new Date(`${BASE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', bufferMinutes: 10 },
    tasks: [
      { id: 't1', title: 'Alpha', priority: 5, estimatedDuration: 60, projectId: 'p1' },
      { id: 't2', title: 'Beta', priority: 4, estimatedDuration: 45, projectId: 'p2' },
    ],
    projects: [
      { id: 'p1', name: 'A', executionMode: 'independent', taskIds: ['t1'] },
      { id: 'p2', name: 'B', executionMode: 'independent', taskIds: ['t2'] },
    ],
  }));
  return runSchedulerV1(context).timeline;
}

describe('Expected Execution objective', () => {
  it('defines maximum sustainable execution as the optimization objective', () => {
    expect(OPTIMIZATION_OBJECTIVE).toBe('maximum_sustainable_execution');
    expect(OPTIMIZATION_OBJECTIVE_LABEL).toBe('Expected Execution');
    expect(REWARD_KEYS).toHaveLength(5);
    expect(CONSTRAINT_KEYS).toHaveLength(5);
    expect(totalWeightForKind('reward')).toBeCloseTo(1, 5);
    expect(totalWeightForKind('constraint')).toBeCloseTo(1, 5);
  });

  it('scores timelines with EES-backed reward and penalty breakdown', () => {
    const timeline = makeTimeline();
    const score = scoreExpectedExecution(timeline);

    expect(score.objective).toBe('maximum_sustainable_execution');
    expect(score.objectiveLabel).toBe('Expected Execution');
    expect(score.rewards).toHaveLength(10);
    expect(score.constraints).toHaveLength(7);
    expect(score.dimensions).toHaveLength(17);
    expect(score.total).toBeGreaterThanOrEqual(0);
    expect(score.total).toBeLessThanOrEqual(100);
    expect(score.rewardSubtotal).toBeGreaterThan(0);
    expect(score.constraintPenalty).toBeGreaterThanOrEqual(0);
  });

  it('classifies dimensions as reward or constraint', () => {
    const score = scoreExpectedExecution(makeTimeline());
    const eesKeys = [
      'executionDensity',
      'workValue',
      'deadlineProgress',
      'sessionContinuity',
      'recovery',
      'momentum',
      'breakQuality',
      'energyAlignment',
      'dependency',
      'scheduleConfidence',
    ];

    for (const reward of score.rewards) {
      expect(reward.kind).toBe('reward');
      expect(reward.weightedContribution).toBeGreaterThanOrEqual(0);
      expect(eesKeys).toContain(reward.key);
    }

    for (const constraint of score.constraints) {
      expect(constraint.kind).toBe('constraint');
      expect(constraint.weightedContribution).toBeLessThanOrEqual(0);
      expect(constraint.penaltyContribution).toBeGreaterThanOrEqual(0);
    }
  });

  it('total equals reward subtotal minus constraint penalty (clamped)', () => {
    const score = scoreExpectedExecution(makeTimeline());
    const raw = score.rewardSubtotal - score.constraintPenalty;
    const expected = Math.max(0, Math.min(100, Math.round(raw * 100) / 100));
    expect(score.total).toBe(expected);
  });

  it('scoreTimeline delegates to scoreExpectedExecution', () => {
    const timeline = makeTimeline();
    expect(scoreTimeline(timeline)).toEqual(scoreExpectedExecution(timeline));
  });

  it('is deterministic', () => {
    const timeline = makeTimeline();
    const a = scoreExpectedExecution(timeline);
    const b = scoreExpectedExecution(timeline);
    expect(a.total).toBe(b.total);
    expect(a.dimensions.map((d) => d.key)).toEqual(b.dimensions.map((d) => d.key));
  });
});
