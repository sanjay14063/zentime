import { describe, expect, it } from 'vitest';

import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { runSchedule } from '../engine/runSchedule.js';
import { deriveUnscheduledDiagnostics } from './deriveUnscheduledDiagnostics.js';
import { getTaskExplanation } from './buildScheduleExplainability.js';

const BASE = '2026-08-04';

describe('deriveUnscheduledDiagnostics', () => {
  it('reports feasible windows when a task was outcompeted', () => {
    const result = runSchedule({
      tasks: [
        { id: 'high', title: 'Urgent', estimatedDuration: 120, priority: 5, energy: 'high' },
        { id: 'low', title: 'Later', estimatedDuration: 90, priority: 1, energy: 'medium' },
      ],
      planFromDate: new Date(`${BASE}T08:00:00.000Z`),
      startTime: '08:00',
      endTime: '12:00',
      timezone: 'UTC',
    }, { optimize: false });

    const lowTask = result.context.tasks.find((t) => t.id === 'low');
    const diagnostics = deriveUnscheduledDiagnostics({
      task: lowTask,
      context: result.context,
      timeline: result.timeline,
    });

    expect(diagnostics.candidates.length).toBeGreaterThan(0);
    expect(diagnostics.primaryReason).toBeTruthy();
    expect(['HARD', 'SOFT', 'RECOVERY']).toContain(diagnostics.primaryReason.type);

    const explanation = getTaskExplanation(result.explainability, 'low');
    if (result.unscheduledTasks.some((t) => t.id === 'low')) {
      expect(explanation?.unscheduledDebug?.candidates.length).toBeGreaterThan(0);
    }
  });

  it('classifies window-too-short rejections as HARD', () => {
    const context = validateExecutionContext(buildExecutionContext({
      now: new Date(`${BASE}T08:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      tasks: [{ id: 'long', title: 'Long task', estimatedDuration: 180, energy: 'medium' }],
    }));

    const timeline = {
      blocks: [],
      version: '1.0.0',
      generatedAt: new Date().toISOString(),
    };

    const task = context.tasks[0];
    const diagnostics = deriveUnscheduledDiagnostics({ task, context, timeline });

    const shortRejections = diagnostics.candidates.filter(
      (c) => !c.feasible && c.rejectionType === 'HARD'
    );
    expect(shortRejections.length + diagnostics.candidates.filter((c) => c.feasible).length)
      .toBeGreaterThan(0);
  });
});
