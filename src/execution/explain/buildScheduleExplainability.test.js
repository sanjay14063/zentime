import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { runSchedule } from '../engine/runSchedule.js';
import {
  buildScheduleExplainability,
  formatSchedulingWhy,
  getTaskExplanation,
} from '../explain/buildScheduleExplainability.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';

const BASE = '2026-08-04';

function sampleInput(overrides = {}) {
  return {
    tasks: [
      { id: 't1', title: 'Write essay', priority: 5, estimatedDuration: 60, deadline: BASE },
      { id: 't2', title: 'Quick email', priority: 3, estimatedDuration: 30 },
      { id: 't3', title: 'Blocked task', projectId: 'p1', sortOrder: 2, estimatedDuration: 30 },
      { id: 't4', title: 'First in seq', projectId: 'p1', sortOrder: 1, estimatedDuration: 30 },
    ],
    projects: [{ id: 'p1', name: 'Seq', executionMode: 'sequential', taskIds: ['t4', 't3'] }],
    // Pinned clock so "today" always has capacity regardless of when tests run.
    planFromDate: new Date(`${BASE}T08:00:00.000Z`),
    targetDate: new Date(`${BASE}T10:00:00.000Z`),
    weekStart: new Date(`${BASE}T00:00:00.000Z`),
    peakHours: ['09:00-12:00'],
    startTime: '08:00',
    endTime: '20:00',
    timezone: 'UTC',
    ...overrides,
  };
}

describe('buildScheduleExplainability', () => {
  it('builds explanations for scheduled tasks', () => {
    const result = runSchedule(sampleInput());
    const explanation = getTaskExplanation(result.explainability, 't1');

    expect(explanation).toBeTruthy();
    expect(explanation?.status).toBe('scheduled');
    expect(explanation?.schedulingReasons.length).toBeGreaterThan(0);
    expect(explanation?.scoreBreakdown?.total).toBeGreaterThan(0);
    expect(explanation?.confidence).toBeGreaterThan(0);
    expect(explanation?.durationMinutes).toBeGreaterThan(0);
    expect(explanation?.summary.length).toBeGreaterThan(0);
  });

  it('includes window fit and priority reasons', () => {
    const result = runSchedule(sampleInput());
    const explanation = getTaskExplanation(result.explainability, 't1');

    expect(explanation?.schedulingReasonCodes).toContain('window_fit');
    expect(
      explanation?.schedulingReasons.some((r) =>
        /minute block|priority|Deadline|focus/i.test(r)
      )
    ).toBe(true);
  });

  it('attaches structured debug for scheduled tasks', () => {
    const result = runSchedule(sampleInput(), { optimize: true });
    const explanation = getTaskExplanation(result.explainability, 't1');

    expect(explanation?.debug).toBeTruthy();
    expect(explanation?.debug?.finalScore.placementScore).toBeGreaterThan(0);
    expect(explanation?.debug?.whyDay.length).toBeGreaterThan(0);
    expect(explanation?.debug?.whyTime.length).toBeGreaterThan(0);
    expect(explanation?.debug?.alternatives.length).toBeGreaterThan(0);
    expect(explanation?.debug?.alternatives.some((a) => a.chosen)).toBe(true);
    expect(explanation?.debug?.recoveryConstraints.length).toBeGreaterThan(0);
    expect(explanation?.debug?.confidence).toBeGreaterThan(0);
  });

  it('explains blocked tasks', () => {
    const context = validateExecutionContext(buildExecutionContext({
      tasks: [{ id: 'blocked', title: 'Blocked task', estimatedDuration: 30, projectId: 'p1' }],
      projects: [{ id: 'p1', name: 'Seq', executionMode: 'sequential', taskIds: ['first', 'blocked'] }],
      now: new Date(`${BASE}T10:00:00.000Z`),
      planFromDate: BASE,
    }));

    const blockedTask = {
      ...context.tasks[0],
      isBlocked: true,
      blockedReason: 'Blocked by First in seq.',
      blockedByTitle: 'First in seq',
    };

    const explainability = buildScheduleExplainability({
      context: { ...context, tasks: [blockedTask] },
      timeline: {
        planFromDate: BASE,
        horizonDays: 7,
        generatedAt: new Date().toISOString(),
        days: [],
        blocks: [],
      },
      deferredTasks: [blockedTask],
    });

    const explanation = getTaskExplanation(explainability, 'blocked');

    expect(explanation?.status).toBe('blocked');
    expect(explanation?.blockedReason).toBeTruthy();
    expect(formatSchedulingWhy(explanation)).toMatch(/Blocked/i);
  });

  it('includes validation results in bundle', () => {
    const result = runSchedule(sampleInput());

    expect(result.explainability.validation).toBeTruthy();
    expect(Array.isArray(result.explainability.validation.passes)).toBe(true);
    expect(result.explainability.priorityScores.length).toBeGreaterThan(0);
    expect(result.explainability.debug.context.tasks.length).toBeGreaterThan(0);
  });

  it('maps explanations onto legacy timetable blocks', () => {
    const result = runSchedule(sampleInput());
    const taskBlock = result.timeline.blocks.find(
      (b) => b.type === ExecutionBlockType.TASK && b.taskId === 't1'
    );

    expect(taskBlock).toBeTruthy();
    const explanation = getTaskExplanation(
      result.explainability,
      't1',
      taskBlock?.id
    );
    expect(explanation?.blockId).toBe(taskBlock?.id);
  });

  it('includes optimization decisions when enabled', () => {
    const result = runSchedule(sampleInput(), { optimize: true });

    expect(result.optimization).toBeTruthy();
    expect(result.explainability.optimization?.strategy).toBeTruthy();
    expect(result.explainability.optimization?.decisions.length).toBeGreaterThan(0);
  });

  it('adds optimizer placement reasons to scheduled tasks', () => {
    const result = runSchedule(sampleInput(), { optimize: true });
    const taskBlock = result.timeline.blocks.find(
      (b) => b.type === ExecutionBlockType.TASK && b.taskId === 't1'
    );
    const explanation = getTaskExplanation(
      result.explainability,
      't1',
      taskBlock?.id
    );

    expect(explanation?.schedulingReasons.length).toBeGreaterThan(0);
    expect(explanation?.explanations.some((e) => e.dimension === 'optimization' || e.dimension === 'placement')).toBe(true);
  });

  it('schedules tasks without a user duration using estimates', () => {
    const result = runSchedule(sampleInput({
      tasks: [
        { id: 'sized', title: 'Write essay', estimatedDuration: 60 },
        { id: 'unsized', title: 'Reply to email' },
      ],
      projects: [],
    }));

    const explanation = getTaskExplanation(result.explainability, 'unsized');

    expect(explanation?.status).toBe('scheduled');
    expect(explanation?.durationSource).toBe('HEURISTIC');
    expect(explanation?.durationConfidence).toMatch(/HIGH|MEDIUM/);
    expect(explanation?.durationMinutes).toBeGreaterThan(0);
    expect(result.timeline.blocks.some((b) => b.taskId === 'unsized')).toBe(true);
  });

  it('reports a user duration source when an estimate exists', () => {
    const result = runSchedule(sampleInput());
    const explanation = getTaskExplanation(result.explainability, 't1');

    expect(explanation?.durationSource).toBe('USER');
    expect(explanation?.durationConfidence).toBe('HIGH');
    expect(explanation?.durationMinutes).toBeGreaterThan(0);
  });

  it('describes the final placement, not the initial one', () => {
    const result = runSchedule(sampleInput(), { optimize: true });

    for (const block of result.timeline.blocks) {
      if (block.type !== ExecutionBlockType.TASK) continue;

      const explanation = getTaskExplanation(result.explainability, block.taskId, block.id);
      expect(explanation?.placement?.dateKey).toBe(block.dateKey);
      expect(explanation?.placement?.startMinutes).toBe(block.startMinutes);
      expect(explanation?.placement?.endMinutes).toBe(block.endMinutes);
    }
  });

  it('regenerates explanations for tasks the optimizer moved', () => {
    const result = runSchedule(sampleInput(), { optimize: true });
    const baseline = result.optimization?.baselineTimeline;
    expect(baseline).toBeTruthy();

    const baselineByTask = new Map(
      baseline.blocks
        .filter((b) => b.type === ExecutionBlockType.TASK)
        .map((b) => [b.taskId, b])
    );

    const moved = result.timeline.blocks.filter((b) => {
      if (b.type !== ExecutionBlockType.TASK) return false;
      const before = baselineByTask.get(b.taskId);
      return before
        && (before.dateKey !== b.dateKey || before.startMinutes !== b.startMinutes);
    });

    // Nothing to prove if the optimizer kept the baseline, but when it does move
    // a task the explanation must describe where the task ended up.
    for (const block of moved) {
      const before = baselineByTask.get(block.taskId);
      const explanation = getTaskExplanation(result.explainability, block.taskId, block.id);

      expect(explanation?.placement?.startMinutes).toBe(block.startMinutes);
      expect(explanation?.placement?.startMinutes).not.toBe(before.startMinutes);
      expect(explanation?.placement?.dateKey).toBe(block.dateKey);
    }
  });

  it('cites the final free window and neighbouring blocks', () => {
    const result = runSchedule(sampleInput({
      googleCalendarEvents: [{
        id: 'gym',
        title: 'Gym',
        start: `${BASE}T09:00:00.000Z`,
        end: `${BASE}T10:00:00.000Z`,
        eventDate: BASE,
        startMinutes: 540,
        endMinutes: 600,
      }],
    }), { optimize: true });

    const afterGym = result.timeline.blocks.find(
      (b) => b.type === ExecutionBlockType.TASK && b.dateKey === BASE && b.startMinutes >= 600
    );
    expect(afterGym).toBeTruthy();

    const explanation = getTaskExplanation(result.explainability, afterGym.taskId, afterGym.id);
    const placement = explanation?.placement;

    expect(placement?.windowStartMinutes).toBeLessThanOrEqual(afterGym.startMinutes);
    expect(placement?.windowEndMinutes).toBeGreaterThanOrEqual(afterGym.endMinutes);
    expect(explanation?.schedulingReasons.some((r) => /Gym/.test(r))).toBe(true);
  });

  it('explains which work session a task was grouped into', () => {
    const result = runSchedule(sampleInput({
      tasks: [
        { id: 'inbox', title: 'Sort inbox', priority: 2, estimatedDuration: 15, energy: 'low' },
        { id: 'email', title: 'Reply to emails', priority: 2, estimatedDuration: 20, energy: 'low' },
      ],
      projects: [],
    }), { optimize: false });

    const explanation = getTaskExplanation(result.explainability, 'inbox');

    expect(explanation?.schedulingReasonCodes).toContain('session_batch');
    expect(
      explanation?.schedulingReasons.some((r) => /Batched with .*Reply to emails/.test(r))
    ).toBe(true);
  });

  it('summarizes the day as sessions derived from the final timeline', () => {
    const result = runSchedule(sampleInput(), { optimize: true });
    const sessions = result.explainability.sessions ?? [];

    expect(sessions.length).toBeGreaterThan(0);

    for (const session of sessions) {
      expect(session.minutes).toBe(session.endMinutes - session.startMinutes);
      expect(session.taskIds.length).toBeGreaterThan(0);

      // Every task credited to a session must really be there on the timeline.
      for (const taskId of session.taskIds) {
        const block = result.timeline.blocks.find(
          (b) => b.type === ExecutionBlockType.TASK
            && b.taskId === taskId
            && b.dateKey === session.dateKey
            && b.startMinutes >= session.startMinutes
            && b.endMinutes <= session.endMinutes
        );
        expect(block).toBeTruthy();
      }
    }
  });
});
