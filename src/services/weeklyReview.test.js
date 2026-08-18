import { describe, it, expect } from 'vitest';
import { startOfWeek, endOfWeek } from 'date-fns';
import {
  buildCompletionRateInsightText,
  buildWeeklyReviewInsightList,
  computeWeeklyReviewMetrics,
  formatCompletionRateLabel,
  metricsToWeeklyAdjustment,
  selectCurrentWeekReview,
  toReviewDate,
} from './weeklyReview.js';

const ANCHOR = new Date('2026-08-12T12:00:00');
const weekStart = startOfWeek(ANCHOR, { weekStartsOn: 1 });
const weekEnd = endOfWeek(ANCHOR, { weekStartsOn: 1 });

function plannedTask(id, { completed = false, completedAt = null, hidden = false } = {}) {
  return {
    id,
    hidden,
    scheduledStart: '2026-08-11T09:00:00.000Z',
    completed,
    completedAt: completedAt ?? (completed ? '2026-08-12T10:00:00.000Z' : null),
    status: completed ? 'completed' : 'pending',
  };
}

function buildTasks(count, completedCount) {
  return Array.from({ length: count }, (_, index) => {
    const id = `task-${index + 1}`;
    return plannedTask(id, { completed: index < completedCount });
  });
}

function computeForTasks(tasks, executionBlocks = []) {
  return computeWeeklyReviewMetrics({
    tasks,
    sessions: [],
    executionBlocks,
    weekStart,
    weekEnd,
    now: ANCHOR,
  });
}

function insightRate(insights) {
  const completionInsight = insights.find((item) => /completion rate/i.test(item.text));
  const match = completionInsight?.text.match(/(\d+)%/);
  return match ? Number(match[1]) : null;
}

describe('weeklyReview metrics', () => {
  it('toReviewDate parses ISO strings', () => {
    const date = toReviewDate('2026-08-11T10:00:00.000Z');
    expect(date).toBeInstanceOf(Date);
    expect(date?.getFullYear()).toBe(2026);
  });

  it('selectCurrentWeekReview finds review for current week', () => {
    const review = selectCurrentWeekReview([
      {
        weekStart: weekStart.toISOString(),
        strategicQuestion: 'Ship the feature',
        createdAt: '2026-08-12T09:00:00.000Z',
      },
    ], weekStart, weekEnd);

    expect(review?.strategicQuestion).toBe('Ship the feature');
  });

  it('CASE A: 10 planned, 2 completed → headline and insight both 20%', () => {
    const metrics = computeForTasks(buildTasks(10, 2));
    const adjustment = metricsToWeeklyAdjustment(metrics);

    expect(metrics.plannedTaskCount).toBe(10);
    expect(metrics.completedTaskCount).toBe(2);
    expect(metrics.completionRate).toBe(20);
    expect(adjustment.completion_rate).toBe(20);

    const insights = buildWeeklyReviewInsightList({ metrics, weekStart, weekEnd });
    expect(insightRate(insights)).toBe(20);
    expect(buildCompletionRateInsightText(metrics)).toContain('20%');
    expect(formatCompletionRateLabel(metrics)).toBe('20%');
  });

  it('CASE B: 10 planned, 0 completed → headline and insight both 0%', () => {
    const metrics = computeForTasks(buildTasks(10, 0));
    expect(metrics.completionRate).toBe(0);

    const insights = buildWeeklyReviewInsightList({ metrics, weekStart, weekEnd });
    expect(insightRate(insights)).toBe(0);
    expect(buildCompletionRateInsightText(metrics)).toContain('0%');
  });

  it('CASE C: 10 planned, 10 completed → headline and insight both 100%', () => {
    const metrics = computeForTasks(buildTasks(10, 10));
    expect(metrics.completionRate).toBe(100);

    const insights = buildWeeklyReviewInsightList({ metrics, weekStart, weekEnd });
    expect(insightRate(insights)).toBe(100);
  });

  it('CASE D: no planned tasks → N/A, not 0%', () => {
    const metrics = computeForTasks([]);
    expect(metrics.completionRate).toBeNull();
    expect(metrics.completionRateStatus).toBe('no_planned_tasks');
    expect(formatCompletionRateLabel(metrics)).toBe('N/A');

    const insights = buildWeeklyReviewInsightList({ metrics, weekStart, weekEnd });
    expect(insights[0].text).toMatch(/isn't meaningful/i);
    expect(insightRate(insights)).toBeNull();
  });

  it('CASE E: hidden completed task still counts toward weekly analytics', () => {
    const metrics = computeForTasks([
      plannedTask('visible-open'),
      plannedTask('hidden-done', { completed: true, hidden: true }),
    ]);

    expect(metrics.plannedTaskCount).toBe(2);
    expect(metrics.completedTaskCount).toBe(1);
    expect(metrics.completionRate).toBe(50);
  });

  it('CASE F: one task split into 3 execution blocks counts once', () => {
    const metrics = computeForTasks(
      [plannedTask('split-task', { completed: true })],
      [
        { taskId: 'split-task', dateKey: '2026-08-11', type: 'TASK' },
        { taskId: 'split-task', dateKey: '2026-08-12', type: 'TASK' },
        { taskId: 'split-task', dateKey: '2026-08-13', type: 'TASK' },
      ],
    );

    expect(metrics.plannedTaskCount).toBe(1);
    expect(metrics.completedTaskCount).toBe(1);
    expect(metrics.completionRate).toBe(100);
  });

  it('CASE G: rescheduled task is not double-counted', () => {
    const metrics = computeForTasks(
      [{
        id: 'rescheduled',
        scheduledStart: '2026-08-13T09:00:00.000Z',
        scheduledEnd: '2026-08-13T10:00:00.000Z',
        completed: false,
        status: 'pending',
      }],
      [
        { taskId: 'rescheduled', dateKey: '2026-08-11', type: 'TASK' },
        { taskId: 'rescheduled', dateKey: '2026-08-13', type: 'TASK' },
      ],
    );

    expect(metrics.plannedTaskCount).toBe(1);
  });

  it('headline adjustment and insight always share completion rate', () => {
    const metrics = computeForTasks(buildTasks(8, 1));
    const adjustment = metricsToWeeklyAdjustment(metrics);
    const insights = buildWeeklyReviewInsightList({ metrics, weekStart, weekEnd });

    expect(adjustment.completion_rate).toBe(metrics.completionRate);
    expect(insightRate(insights)).toBe(metrics.completionRate);
  });
});
