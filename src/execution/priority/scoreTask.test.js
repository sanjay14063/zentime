import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import {
  scoreTask,
  scoreTasks,
} from './scoreTask.js';
import {
  scoreDeadlineUrgency,
  scoreDependencyChain,
  scoreOverduePenalty,
  scorePriority,
  daysBetweenDateKeys,
  getTodayCapacity,
} from './components.js';

const BASE_DATE = '2026-08-04';

/** @returns {import('../models/ExecutionContext.ts').ExecutionContext} */
function makeContext(overrides = {}) {
  const raw = buildExecutionContext({
    now: new Date(`${BASE_DATE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE_DATE,
    settings: {
      workingHoursStart: '08:00',
      workingHoursEnd: '20:00',
      bufferMinutes: 10,
    },
    ...overrides,
  });
  return validateExecutionContext(raw);
}

describe('scoreTask', () => {
  it('is deterministic for the same inputs', () => {
    const context = makeContext({
      tasks: [
        { id: 't1', title: 'Report', priority: 4, estimatedDuration: 60, deadline: '2026-08-06' },
      ],
    });
    const task = context.tasks[0];

    const first = scoreTask(task, context);
    const second = scoreTask(task, context);

    expect(first).toEqual(second);
  });

  it('combines components into an overall score with breakdown', () => {
    const context = makeContext({
      tasks: [
        {
          id: 't1',
          title: 'Due soon',
          priority: 5,
          estimatedDuration: 45,
          deadline: '2026-08-04',
          createdAt: '2026-07-20T00:00:00.000Z',
        },
        { id: 't2', title: 'Depends', dependsOn: ['t1'] },
      ],
      projects: [{ id: 'p1', name: 'Work', executionMode: 'sequential', taskIds: ['t1', 't2'] }],
    });

    const result = scoreTask(context.tasks[0], context);

    expect(result.total).toBeGreaterThan(0);
    expect(result.total).toBeLessThanOrEqual(100);
    expect(result.components).toHaveLength(9);
    expect(result.components.reduce((s, c) => s + c.points, 0)).toBeGreaterThanOrEqual(result.total);
    expect(result.confidence).toBeGreaterThan(0);
    expect(result.confidence).toBeLessThanOrEqual(1);
    expect(result.explanation).toContain('Final Score =');
    expect(result.blocked).toBe(false);
  });

  it('reflects deadline urgency and overdue penalty', () => {
    const dueToday = makeContext({
      tasks: [{ id: 'a', title: 'Today', deadline: BASE_DATE, estimatedDuration: 30 }],
    });
    const overdue = makeContext({
      tasks: [{ id: 'b', title: 'Late', deadline: '2026-08-01', estimatedDuration: 30 }],
    });
    const noDeadline = makeContext({
      tasks: [{ id: 'c', title: 'Open', estimatedDuration: 30 }],
    });

    expect(scoreTask(dueToday.tasks[0], dueToday).total)
      .toBeGreaterThan(scoreTask(noDeadline.tasks[0], noDeadline).total);
    expect(scoreTask(overdue.tasks[0], overdue).total)
      .toBeGreaterThan(scoreTask(dueToday.tasks[0], dueToday).total);
  });

  it('scales priority component with user priority', () => {
    const low = makeContext({ tasks: [{ id: 'l', title: 'Low', priority: 1, estimatedDuration: 30 }] });
    const high = makeContext({ tasks: [{ id: 'h', title: 'High', priority: 5, estimatedDuration: 30 }] });

    const lowPriorityPts = scoreTask(low.tasks[0], low).components.find((c) => c.key === 'priority')?.points;
    const highPriorityPts = scoreTask(high.tasks[0], high).components.find((c) => c.key === 'priority')?.points;

    expect(highPriorityPts).toBeGreaterThan(lowPriorityPts ?? 0);
    expect(scorePriority(high.tasks[0])).toBe(15);
    expect(scorePriority(low.tasks[0])).toBe(3);
  });

  it('rewards dependency chain importance', () => {
    const context = makeContext({
      tasks: [
        { id: 'blocker', title: 'Blocker', estimatedDuration: 30 },
        { id: 'dep-a', title: 'A', dependsOn: ['blocker'], estimatedDuration: 30 },
        { id: 'dep-b', title: 'B', dependsOn: ['blocker'], estimatedDuration: 30 },
      ],
    });

    const blockerScore = scoreDependencyChain(context.tasks[0], context);
    const leafScore = scoreDependencyChain(context.tasks[1], context);

    expect(blockerScore).toBeGreaterThan(leafScore);
  });

  it('reduces score for blocked tasks but keeps them in breakdown', () => {
    const context = makeContext({
      tasks: [
        { id: 'a', title: 'First', projectId: 'p1', sortOrder: 1, estimatedDuration: 30, priority: 5 },
        { id: 'b', title: 'Second', projectId: 'p1', sortOrder: 2, estimatedDuration: 30, priority: 5 },
      ],
      projects: [{ id: 'p1', name: 'Seq', executionMode: 'sequential', taskIds: ['a', 'b'] }],
    });

    const blocked = context.tasks.find((t) => t.id === 'b');
    const result = scoreTask(blocked, context);

    expect(result.blocked).toBe(true);
    expect(result.total).toBeLessThanOrEqual(25);
    expect(result.explanation).toContain('blocked');
    expect(result.components.length).toBe(9);
  });

  it('includes calendar pressure and available focus when commitments exist', () => {
    const context = makeContext({
      tasks: [{ id: 't1', title: 'Work block', estimatedDuration: 60 }],
      googleCalendarEvents: [
        {
          id: 'meet',
          title: 'Meeting',
          start: `${BASE_DATE}T09:00:00.000Z`,
          end: `${BASE_DATE}T11:00:00.000Z`,
          eventDate: BASE_DATE,
          startMinutes: 540,
          endMinutes: 660,
        },
      ],
    });

    const result = scoreTask(context.tasks[0], context);
    const calendar = result.components.find((c) => c.key === 'calendarPressure');
    const focus = result.components.find((c) => c.key === 'availableFocusTime');

    expect(calendar?.points).toBeGreaterThan(0);
    expect(focus?.points).toBeGreaterThan(0);
  });

  it('formats explanation with top contributors', () => {
    const context = makeContext({
      tasks: [{
        id: 't1',
        title: 'Important',
        priority: 5,
        deadline: BASE_DATE,
        estimatedDuration: 45,
      }],
    });

    const result = scoreTask(context.tasks[0], context);

    expect(result.explanation).toMatch(/Deadline \+\d+/);
    expect(result.explanation).toMatch(/Priority \+\d+/);
    expect(result.explanation).toMatch(/Final Score = \d+/);
  });
});

describe('scoreTasks', () => {
  it('returns tasks sorted by score descending with deterministic tie-break', () => {
    const context = makeContext({
      tasks: [
        { id: 'aaa', title: 'Low', priority: 2, estimatedDuration: 30 },
        { id: 'bbb', title: 'High', priority: 5, deadline: BASE_DATE, estimatedDuration: 30 },
        { id: 'ccc', title: 'Mid', priority: 4, deadline: '2026-08-10', estimatedDuration: 30 },
      ],
    });

    const ranked = scoreTasks(context);

    expect(ranked).toHaveLength(3);
    expect(ranked[0].task.id).toBe('bbb');
    expect(ranked[0].score.total).toBeGreaterThanOrEqual(ranked[1].score.total);
    expect(ranked[1].score.total).toBeGreaterThanOrEqual(ranked[2].score.total);
  });

  it('excludes completed tasks', () => {
    const context = makeContext({
      tasks: [
        { id: 'done', title: 'Done', status: 'completed', completed: true },
        { id: 'todo', title: 'Todo', estimatedDuration: 30 },
      ],
    });

    expect(scoreTasks(context)).toHaveLength(1);
    expect(scoreTasks(context)[0].task.id).toBe('todo');
  });
});

describe('component helpers', () => {
  it('computes days between date keys', () => {
    expect(daysBetweenDateKeys('2026-08-04', '2026-08-06')).toBe(2);
    expect(daysBetweenDateKeys('2026-08-06', '2026-08-04')).toBe(-2);
  });

  it('scores overdue penalty only when past due', () => {
    const task = { id: 't', title: 'T', dueDate: '2026-08-01', estimatedMinutes: 30 };
    const context = makeContext({ tasks: [task] });

    expect(scoreOverduePenalty(context.tasks[0], context)).toBeGreaterThan(0);
    expect(scoreOverduePenalty(
      { ...task, dueDate: '2026-08-10' },
      context
    )).toBe(0);
  });

  it('computes today capacity from working hours minus commitments', () => {
    const context = makeContext({
      googleCalendarEvents: [{
        id: 'e1',
        title: 'Event',
        start: `${BASE_DATE}T12:00:00.000Z`,
        end: `${BASE_DATE}T13:00:00.000Z`,
        eventDate: BASE_DATE,
        startMinutes: 720,
        endMinutes: 780,
      }],
    });

    const capacity = getTodayCapacity(context);
    expect(capacity.workingMinutes).toBe(720);
    expect(capacity.committedMinutes).toBe(60);
    expect(capacity.availableMinutes).toBeLessThan(capacity.workingMinutes);
  });

  it('deadline urgency is highest when overdue', () => {
    const context = makeContext();
    expect(scoreDeadlineUrgency({ dueDate: '2026-08-01' }, context)).toBe(25);
    expect(scoreDeadlineUrgency({ dueDate: BASE_DATE }, context)).toBe(22);
    expect(scoreDeadlineUrgency({ dueDate: null }, context)).toBe(3);
  });
});
