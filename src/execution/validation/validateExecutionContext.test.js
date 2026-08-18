import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';

const baseInput = {
  now: new Date('2026-08-04T12:00:00Z'),
  timezone: 'UTC',
  planFromDate: '2026-08-04',
};

describe('validateExecutionContext', () => {
  it('estimates duration for tasks without a user-provided value', () => {
    const context = buildExecutionContext({
      ...baseInput,
      tasks: [{ id: 't1', title: 'Write essay' }],
    });

    const validated = validateExecutionContext(context);
    const task = validated.tasks[0];

    expect(task.estimatedMinutes).toBeGreaterThan(0);
    expect(task.needsDuration).toBe(false);
    expect(task.durationSource).toBe('HEURISTIC');
    expect(task.durationConfidence).toMatch(/HIGH|MEDIUM/);
  });

  it('leaves user-provided durations untouched', () => {
    const context = buildExecutionContext({
      ...baseInput,
      tasks: [{ id: 't1', title: 'Write essay', estimatedDuration: 45 }],
    });

    const validated = validateExecutionContext(context);
    const task = validated.tasks[0];

    expect(task.estimatedMinutes).toBe(45);
    expect(task.needsDuration).toBe(false);
    expect(task.durationSource).toBe('USER');
    expect(task.durationConfidence).toBe('HIGH');
  });

  it('detects duplicate task IDs', () => {
    const context = buildExecutionContext({
      ...baseInput,
      tasks: [
        { id: 'dup', title: 'One' },
        { id: 'dup', title: 'Two' },
      ],
    });

    const validated = validateExecutionContext(context);

    expect(validated.validation?.valid).toBe(false);
    expect(validated.validation?.errors.some((e) => e.code === 'duplicate_id.task')).toBe(true);
  });

  it('flags impossible working hours', () => {
    const context = buildExecutionContext({
      ...baseInput,
      settings: {
        workingHoursStart: '20:00',
        workingHoursEnd: '08:00',
      },
    });

    const validated = validateExecutionContext(context);

    expect(validated.validation?.valid).toBe(false);
    expect(validated.validation?.errors.some((e) => e.code === 'constraints.invalid_working_hours')).toBe(true);
  });

  it('clears invalid deadlines', () => {
    const context = buildExecutionContext({
      ...baseInput,
      tasks: [{ id: 't1', title: 'Bad date', deadline: 'not-a-date' }],
    });

    const validated = validateExecutionContext(context);

    expect(validated.tasks[0].dueDate).toBeNull();
    expect(validated.validation?.warnings.some((w) => w.code === 'deadline.invalid')).toBe(true);
  });

  it('blocks tasks with unmet dependencies but keeps them in context', () => {
    const context = buildExecutionContext({
      ...baseInput,
      tasks: [
        { id: 'a', title: 'Blocker' },
        { id: 'b', title: 'Blocked', dependsOn: ['a'] },
      ],
    });

    const validated = validateExecutionContext(context);
    const blocked = validated.tasks.find((t) => t.id === 'b');

    expect(validated.tasks).toHaveLength(2);
    expect(blocked?.isBlocked).toBe(true);
    expect(blocked?.blockedByTaskId).toBe('a');
  });

  it('errors on missing dependency references', () => {
    const context = buildExecutionContext({
      ...baseInput,
      tasks: [{ id: 't1', title: 'Orphan', dependsOn: ['missing'] }],
    });

    const validated = validateExecutionContext(context);

    expect(validated.validation?.valid).toBe(false);
    expect(validated.tasks[0].isBlocked).toBe(true);
    expect(validated.validation?.errors.some((e) => e.code === 'dependency.missing_reference')).toBe(true);
  });

  it('detects circular dependencies', () => {
    const context = buildExecutionContext({
      ...baseInput,
      tasks: [
        { id: 'a', title: 'A', dependsOn: ['b'] },
        { id: 'b', title: 'B', dependsOn: ['a'] },
      ],
    });

    const validated = validateExecutionContext(context);

    expect(validated.validation?.valid).toBe(false);
    expect(validated.validation?.errors.some((e) => e.code === 'dependency.cycle')).toBe(true);
    expect(validated.tasks.every((t) => t.isBlocked)).toBe(true);
  });

  it('notes completed tasks without removing them', () => {
    const context = buildExecutionContext({
      ...baseInput,
      tasks: [
        { id: 'done', title: 'Finished', status: 'completed', completed: true },
      ],
    });

    const validated = validateExecutionContext(context);

    expect(validated.tasks).toHaveLength(1);
    const pass = validated.validation?.passes.find((p) => p.pass === 'completedTasks');
    expect(pass?.issues.some((i) => i.code === 'completed_task.present')).toBe(true);
  });

  it('warns on past deadlines', () => {
    const context = buildExecutionContext({
      ...baseInput,
      tasks: [{ id: 't1', title: 'Late', deadline: '2020-01-01' }],
    });

    const validated = validateExecutionContext(context);

    expect(validated.validation?.warnings.some((w) => w.code === 'deadline.past')).toBe(true);
  });
});
