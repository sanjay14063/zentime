import { describe, expect, it } from 'vitest';

import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { deriveUnusedWindowDiagnostics } from './deriveUnusedWindowDiagnostics.js';
import { buildScheduleExplainability } from './buildScheduleExplainability.js';
import { runSchedulerV1 } from '../scheduling/schedulerV1.js';

const BASE = '2026-08-04';

describe('deriveUnusedWindowDiagnostics', () => {
  it('reports unused capacity when a feasible unscheduled task fits a large gap', () => {
    const context = validateExecutionContext(buildExecutionContext({
      now: new Date(`${BASE}T06:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      tasks: [{
        id: 'orphan',
        title: 'Orphan task',
        estimatedDuration: 90,
        energy: 'medium',
        priority: 4,
      }],
    }));

    const timeline = {
      blocks: [
        {
          id: 'early-task',
          type: ExecutionBlockType.TASK,
          dateKey: BASE,
          startMinutes: 8 * 60,
          endMinutes: 9 * 60 + 30,
          title: 'Morning task',
          taskId: 'early',
          isLocked: false,
          source: 'test',
        },
        {
          id: 'late-task',
          type: ExecutionBlockType.TASK,
          dateKey: BASE,
          startMinutes: 15 * 60,
          endMinutes: 16 * 60 + 30,
          title: 'Late task',
          taskId: 'late',
          isLocked: false,
          source: 'test',
        },
      ],
      days: [{ dateKey: BASE }],
    };

    const diagnostics = deriveUnusedWindowDiagnostics({
      context,
      timeline,
      unscheduledTasks: context.tasks,
    });

    const gap = diagnostics.find((entry) => entry.minutes >= 90 && entry.status === 'UNUSED_CAPACITY');
    expect(gap).toBeTruthy();
    expect(gap?.anyFeasible).toBe(true);
    expect(gap?.candidateTasks.some((candidate) => candidate.taskId === 'orphan' && candidate.feasible)).toBe(true);
  });

  it('is attached to schedule explainability debug output', () => {
    const context = validateExecutionContext(buildExecutionContext({
      now: new Date(`${BASE}T06:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      tasks: [{ id: 'solo', title: 'Solo', estimatedDuration: 45, priority: 3 }],
    }));
    const schedulerResult = runSchedulerV1(context);
    const explainability = buildScheduleExplainability({
      context,
      timeline: schedulerResult.timeline,
      unscheduledTasks: schedulerResult.unscheduledTasks,
      scoredTasks: schedulerResult.scoredTasks,
    });

    expect(Array.isArray(explainability.debug.unusedWindows)).toBe(true);
  });
});
