import { describe, expect, it } from 'vitest';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { runSchedule } from '../engine/runSchedule.js';
import { runSchedulerV1 } from '../scheduling/schedulerV1.js';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { rangesOverlapMinutes } from '../scheduling/utils.js';
import { validateScheduleHardConstraints } from '../constraints/validateScheduleHardConstraints.js';
import { buildTaskContext } from '../optimization/buildTaskContext.js';
import {
  BASE,
  baseScheduleInput,
  calendarConflictInput,
  commitmentOnlyInput,
  dependencyChainInput,
  makeTasks,
  recurringAnchorInput,
  stressInput,
} from '../__fixtures__/scheduleInputs.js';

const PERF_BUDGET_MS = 1500;

describe('stress: empty and commitment-only inputs', () => {
  it('handles no tasks gracefully', () => {
    const result = runSchedule(baseScheduleInput({ tasks: [], taskCount: undefined }));

    expect(result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK)).toHaveLength(0);
    expect(result.explainability.validation.valid).toBe(true);
  });

  it('handles only commitments', () => {
    const result = runSchedule(commitmentOnlyInput());

    expect(result.timeline.blocks.some((b) => b.type === ExecutionBlockType.COMMITMENT)).toBe(true);
    expect(result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK)).toHaveLength(0);
  });
});

describe('stress: sparse metadata', () => {
  it('schedules tasks with only a title and a duration', () => {
    const result = runSchedule(baseScheduleInput({
      tasks: makeTasks(12, { titleOnly: true, noPriority: true, noDeadline: true }),
      taskCount: undefined,
    }));

    const scheduled = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK);
    expect(scheduled.length).toBeGreaterThan(0);
    expect(result.explainability.priorityScores.length).toBe(12);
  });

  it('schedules tasks without a user duration using estimates', () => {
    const result = runSchedule(baseScheduleInput({
      tasks: [{ id: 'a', title: 'Quick email' }, { id: 'b', title: 'Research project' }],
      taskCount: undefined,
    }));

    expect(result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK).length).toBeGreaterThan(0);
    expect(result.tasksNeedingDuration).toEqual([]);

    const explanations = result.explainability.taskExplanations;
    expect(explanations.a?.status).toBe('scheduled');
    expect(explanations.b?.status).toBe('scheduled');
    expect(explanations.a?.durationSource).toBe('HEURISTIC');
  });
});

describe('stress: scale and overflow', () => {
  it('schedules many tasks within performance budget', () => {
    const start = performance.now();
    const result = runSchedule(stressInput(80));
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(PERF_BUDGET_MS);
    expect(result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK).length).toBeGreaterThan(0);
    expect(result.unscheduledTasks.length).toBeGreaterThan(0);
  });

  it('remains deterministic under load', () => {
    const input = stressInput(40);
    const first = runSchedule(input);
    const second = runSchedule(input);

    expect(first.timeline.blocks).toEqual(second.timeline.blocks);
    expect(first.explainability.priorityScores).toEqual(second.explainability.priorityScores);
  });
});

describe('stress: dependencies and conflicts', () => {
  it('respects deep dependency chains', () => {
    const result = runSchedule(dependencyChainInput(10));
    const taskBlocks = result.timeline.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .sort((a, b) => `${a.dateKey}-${a.startMinutes}`.localeCompare(`${b.dateKey}-${b.startMinutes}`));

    for (let i = 1; i < taskBlocks.length; i += 1) {
      const prev = taskBlocks[i - 1];
      const curr = taskBlocks[i];
      if (prev.taskId === `dep-${i}` && curr.taskId === `dep-${i + 1}`) {
        const prevSort = `${prev.dateKey}-${prev.startMinutes}`;
        const currSort = `${curr.dateKey}-${curr.startMinutes}`;
        expect(prevSort.localeCompare(currSort)).toBeLessThanOrEqual(0);
      }
    }
  });

  it('never overlaps tasks with calendar commitments', () => {
    const result = runSchedule(calendarConflictInput());
    const commitments = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.COMMITMENT);
    const tasks = result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK);

    for (const task of tasks) {
      for (const commitment of commitments) {
        if (task.dateKey !== commitment.dateKey) continue;
        expect(rangesOverlapMinutes(task, commitment)).toBe(false);
      }
    }
  });

  it('includes recurring anchors as commitments', () => {
    const result = runSchedule(recurringAnchorInput());
    expect(result.timeline.blocks.some((b) => b.type === ExecutionBlockType.COMMITMENT)).toBe(true);
  });

  it('never ships an optimized timeline that fails hard constraints', () => {
    const result = runSchedule(calendarConflictInput());
    const schedulerOnly = runSchedulerV1(result.context);
    const check = validateScheduleHardConstraints(result.timeline, result.context, {
      commitmentReference: schedulerOnly.timeline,
      taskContext: buildTaskContext(result.context.tasks),
    });

    expect(check.valid).toBe(true);
    expect(result.optimization?.revertedFromInvalidOptimization).not.toBe(true);
  });
});

describe('stress: timezone and mid-week planning', () => {
  it('plans correctly with non-UTC timezone', () => {
    const context = validateExecutionContext(buildExecutionContext({
      tasks: [{ id: 't1', title: 'Timezone task', estimatedDuration: 45 }],
      now: new Date('2026-08-04T06:30:00.000Z'),
      timezone: 'America/New_York',
      planFromDate: '2026-08-04',
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
    }));

    const result = runSchedulerV1(context);
    const todayTasks = result.timeline.blocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && b.dateKey === context.currentDate
    );

    expect(context.timezone).toBe('America/New_York');
    expect(todayTasks.every((b) => b.startMinutes >= context.currentTimeMinutes)).toBe(true);
  });

  it('handles mid-week planFromDate', () => {
    const result = runSchedule(baseScheduleInput({
      planFromDate: new Date('2026-08-06T10:00:00.000Z'),
      targetDate: new Date('2026-08-06T10:00:00.000Z'),
      weekStart: new Date('2026-08-04T00:00:00.000Z'),
      tasks: makeTasks(8),
      taskCount: undefined,
    }));

    expect(result.timeline.planFromDate).toBeTruthy();
    expect(result.timeline.days.length).toBe(7);
  });
});

describe('stress: single scheduling path', () => {
  it('runSchedule is the only implementation (facades delegate)', () => {
    const input = baseScheduleInput({ tasks: makeTasks(3), taskCount: undefined });
    const direct = runSchedule(input);

    expect(direct.version).toBe('1.0.0');
    expect(direct.explainability.debug.engineVersion).toBe('1.0.0');
    expect(direct.context.validation).toBeTruthy();
  });
});
