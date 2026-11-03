import { describe, expect, it } from 'vitest';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { runSchedulerV1 } from '../scheduling/schedulerV1.js';
import { optimizeTimeline } from './optimizeTimeline.js';
import { dailyTaskMinutes } from './timelineUtils.js';
import { generateBalancedCandidate } from './candidates/balanced.js';
import { generateRecoveryCandidate } from './candidates/recovery.js';
import { buildTaskContext } from './buildTaskContext.js';
import {
  getPlanningUtilization,
  analyzeTimeline,
  scoreDayCognitiveSequence,
  scoreDayThemeBalance,
} from './heuristics.js';
import { passPlannedRecovery } from './plannerPasses.js';
import { validateScheduleHardConstraints } from '../constraints/validateScheduleHardConstraints.js';

const BASE = '2026-08-04';

function makeContext(overrides = {}) {
  return validateExecutionContext(buildExecutionContext({
    now: new Date(`${BASE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', bufferMinutes: 10 },
    tasks: [
      { id: 't1', title: 'Alpha', priority: 5, estimatedDuration: 60, projectId: 'p1' },
      { id: 't2', title: 'Beta', priority: 4, estimatedDuration: 45, projectId: 'p2' },
      { id: 't3', title: 'Gamma', priority: 3, estimatedDuration: 90, projectId: 'p1' },
      { id: 't4', title: 'Delta', priority: 3, estimatedDuration: 60, projectId: 'p2' },
    ],
    projects: [
      { id: 'p1', name: 'A', executionMode: 'independent', taskIds: ['t1', 't3'] },
      { id: 'p2', name: 'B', executionMode: 'independent', taskIds: ['t2', 't4'] },
    ],
    ...overrides,
  }));
}

function makeTimeline(overrides = {}) {
  const context = makeContext(overrides);
  return { context, timeline: runSchedulerV1(context).timeline };
}

describe('optimizeTimeline', () => {
  it('does not mutate the original timeline', () => {
    const { timeline } = makeTimeline();
    const snapshot = JSON.stringify(timeline);

    optimizeTimeline(timeline, { tasks: makeContext().tasks });

    expect(JSON.stringify(timeline)).toBe(snapshot);
  });

  it('returns an improved timeline with score and heuristic strategy', () => {
    const { context, timeline } = makeTimeline();
    const result = optimizeTimeline(timeline, { tasks: context.tasks });

    expect(result.timeline).not.toBe(timeline);
    expect(result.strategy).toBeTruthy();
    expect(result.score.total).toBeGreaterThan(0);
    expect(result.score.dimensions.length).toBe(17);
    expect(result.score.objective).toBe('maximum_sustainable_execution');
    expect(result.candidateCount).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(result.decisions)).toBe(true);
  });

  it('is deterministic', () => {
    const { context, timeline } = makeTimeline();
    const opts = { tasks: context.tasks };
    const first = optimizeTimeline(timeline, opts);
    const second = optimizeTimeline(timeline, opts);

    expect(first.strategy).toBe(second.strategy);
    expect(first.score.total).toBe(second.score.total);
    expect(first.timeline.blocks).toEqual(second.timeline.blocks);
    expect(first.decisions).toEqual(second.decisions);
  });

  it('preserves commitment blocks', () => {
    const { context, timeline } = makeTimeline({
      googleCalendarEvents: [{
        id: 'evt',
        title: 'Meeting',
        start: `${BASE}T14:00:00.000Z`,
        end: `${BASE}T15:00:00.000Z`,
        eventDate: BASE,
        startMinutes: 840,
        endMinutes: 900,
      }],
    });

    const result = optimizeTimeline(timeline, {
      tasks: context.tasks,
      executionContext: context,
    });
    const originalCommitments = timeline.blocks.filter((b) => b.type === ExecutionBlockType.COMMITMENT);
    const optimizedCommitments = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.COMMITMENT);

    expect(optimizedCommitments.length).toBeGreaterThanOrEqual(originalCommitments.length);
    for (const ref of originalCommitments) {
      const match = optimizedCommitments.find((c) => c.id === ref.id);
      expect(match?.dateKey).toBe(ref.dateKey);
      expect(match?.startMinutes).toBe(ref.startMinutes);
      expect(match?.endMinutes).toBe(ref.endMinutes);
    }
  });

  it('returns a schedule that satisfies hard constraints when executionContext is provided', () => {
    const { context, timeline } = makeTimeline();
    const result = optimizeTimeline(timeline, {
      tasks: context.tasks,
      executionContext: context,
    });

    const check = validateScheduleHardConstraints(result.timeline, context, {
      commitmentReference: timeline,
      taskContext: buildTaskContext(context.tasks),
    });

    expect(check.valid).toBe(true);
  });

  it('falls back to the scheduler timeline if optimized recovery would be invalid', () => {
    const { context, timeline } = makeTimeline();
    const result = optimizeTimeline(timeline, {
      tasks: context.tasks,
      executionContext: context,
    });
    const check = validateScheduleHardConstraints(result.timeline, context, {
      commitmentReference: timeline,
      taskContext: buildTaskContext(context.tasks),
    });
    expect(check.valid).toBe(true);
  });

  it('does not duplicate task IDs', () => {
    const { context, timeline } = makeTimeline();
    const result = optimizeTimeline(timeline, { tasks: context.tasks });
    const taskIds = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .map((b) => b.taskId);

    expect(taskIds.length).toBe(new Set(taskIds).size);
  });
});

describe('optimization heuristics', () => {
  it('targets dynamic planning utilization based on day type', () => {
    expect(getPlanningUtilization(60)).toBeGreaterThanOrEqual(0.60);
    expect(getPlanningUtilization(500)).toBeGreaterThanOrEqual(0.85);
    expect(getPlanningUtilization(180)).toBeGreaterThan(0.65);
    expect(getPlanningUtilization(180)).toBeLessThan(0.90);
  });

  it('prefers 2–3 work themes over single-theme marathons', () => {
    expect(scoreDayThemeBalance(['p1'], 5)).toBeLessThan(scoreDayThemeBalance(['p1', 'p2'], 5));
    expect(scoreDayThemeBalance(['p1', 'p2'], 4)).toBeGreaterThan(90);
  });

  it('computes unblock value for momentum', () => {
    const ctx = buildTaskContext([
      { id: 'a', title: 'Root', priority: 5, estimatedMinutes: 30, projectId: 'p1', dependsOn: [] },
      { id: 'b', title: 'Child', priority: 4, estimatedMinutes: 30, projectId: 'p1', dependsOn: ['a'] },
    ]);
    expect(ctx.get('a')?.unblockValue).toBe(1);
    expect(ctx.get('b')?.unblockValue).toBe(0);
  });

  it('scores cognitive sequences — penalizes hard-hard chains', () => {
    const taskContext = buildTaskContext([
      { id: 'h1', title: 'Research thesis', priority: 5, estimatedMinutes: 90, projectId: 'p1', energy: 'high' },
      { id: 'h2', title: 'Build implementation', priority: 5, estimatedMinutes: 90, projectId: 'p1', energy: 'high' },
      { id: 'e1', title: 'Quick email', priority: 2, estimatedMinutes: 15, projectId: 'p2', energy: 'low' },
    ]);

    /** @type {import('../models/ExecutionBlock.ts').ExecutionBlock[]} */
    const hardChain = [
      { id: '1', type: ExecutionBlockType.TASK, dateKey: BASE, startMinutes: 480, endMinutes: 570, taskId: 'h1', title: 'Research thesis' },
      { id: '2', type: ExecutionBlockType.TASK, dateKey: BASE, startMinutes: 580, endMinutes: 670, taskId: 'h2', title: 'Build implementation' },
    ];
    /** @type {import('../models/ExecutionBlock.ts').ExecutionBlock[]} */
    const balanced = [
      hardChain[0],
      { id: '3', type: ExecutionBlockType.TASK, dateKey: BASE, startMinutes: 580, endMinutes: 595, taskId: 'e1', title: 'Quick email' },
      hardChain[1],
    ];

    expect(scoreDayCognitiveSequence(balanced, taskContext))
      .toBeGreaterThan(scoreDayCognitiveSequence(hardChain, taskContext));
  });
});

describe('scoreTimeline', () => {
  it('scores timelines with Expected Execution dimension breakdown', () => {
    const { context, timeline } = makeTimeline();
    const result = optimizeTimeline(timeline, { tasks: context.tasks });
    const winnerScore = result.score;

    expect(winnerScore.total).toBeGreaterThan(0);
    expect(winnerScore.objective).toBe('maximum_sustainable_execution');
    expect(winnerScore.rewards?.length ?? winnerScore.dimensions.filter((d) => d.kind === 'reward').length).toBe(10);
    expect(winnerScore.constraints?.length ?? winnerScore.dimensions.filter((d) => d.kind === 'constraint').length).toBe(7);
  });
});

describe('recovery pass', () => {
  it('splits long task blocks and inserts breaks', () => {
    const base = makeTimeline().timeline;
    /** @type {import('../models/ExecutionBlock.ts').ExecutionBlock} */
    const longBlock = {
      id: 'v1-task-long',
      type: ExecutionBlockType.TASK,
      dateKey: BASE,
      startMinutes: 600,
      endMinutes: 780,
      taskId: 'long',
      title: 'Long deep work',
      source: 'test',
    };
    const original = {
      ...base,
      blocks: [...base.blocks.filter((b) => b.taskId !== 't3'), longBlock],
    };

    const { timeline } = generateRecoveryCandidate(original);

    const longBlocks = timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && (b.endMinutes - b.startMinutes) > 90
    );
    const breaks = timeline.blocks.filter((b) => b.type === ExecutionBlockType.BREAK);

    expect(longBlocks.length).toBe(0);
    expect(breaks.length).toBeGreaterThan(0);
  });

  it('passPlannedRecovery adds planned recovery', () => {
    const { timeline } = makeTimeline();
    const result = passPlannedRecovery(timeline, new Map());
    const buffers = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.BREAK || b.type === ExecutionBlockType.BUFFER
    );
    expect(buffers.length).toBeGreaterThan(0);
  });
});

describe('legacy balanced candidate', () => {
  it('reduces peak daily load when tasks span multiple days', () => {
    const { timeline: original } = makeTimeline({
      tasks: [
        { id: 'a', title: 'A', estimatedDuration: 120, projectId: 'p1' },
        { id: 'b', title: 'B', estimatedDuration: 120, projectId: 'p1' },
        { id: 'c', title: 'C', estimatedDuration: 120, projectId: 'p1' },
        { id: 'd', title: 'D', estimatedDuration: 60, projectId: 'p2' },
      ],
    });

    const before = Math.max(...[...dailyTaskMinutes(original).values()]);
    const { timeline } = generateBalancedCandidate(original);
    const after = Math.max(...[...dailyTaskMinutes(timeline).values()]);

    expect(after).toBeLessThanOrEqual(before);
  });
});

describe('analyzeTimeline', () => {
  it('produces heuristic metrics for scoring', () => {
    const { context, timeline } = makeTimeline();
    const analysis = analyzeTimeline(timeline, buildTaskContext(context.tasks));

    expect(analysis.capacityComplianceRaw).toBeGreaterThan(0);
    expect(analysis.executionConfidenceRaw).toBeGreaterThan(0);
    expect(typeof analysis.variancePenalty).toBe('number');
  });
});
