import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';

describe('buildExecutionContext', () => {
  it('gathers and normalizes all input sources', () => {
    const context = buildExecutionContext({
      now: new Date('2026-08-04T10:30:00.000Z'),
      timezone: 'UTC',
      planFromDate: '2026-08-04',
      tasks: [
        { id: 't1', title: 'Write report', priority: 4, difficulty: 'high', estimatedDuration: 60 },
        { id: 't2', title: 'Email team', projectId: 'p1' },
      ],
      projects: [
        { id: 'p1', name: 'Work', executionMode: 'sequential', taskIds: ['t1', 't2'] },
      ],
      recurringAnchors: [
        {
          id: 'anchor-gym',
          title: 'Gym',
          daysOfWeek: [1, 3, 5],
          startTime: '07:00',
          endTime: '08:00',
          rigidityLevel: 'hard',
        },
      ],
      googleCalendarEvents: [
        {
          id: 'gcal-1',
          title: 'Standup',
          start: '2026-08-04T09:00:00.000Z',
          end: '2026-08-04T09:30:00.000Z',
          eventDate: '2026-08-04',
          startMinutes: 540,
          endMinutes: 570,
        },
      ],
      settings: {
        weeklyTargetMinutes: 900,
        workingHoursStart: '09:00',
        workingHoursEnd: '18:00',
        bufferMinutes: 15,
      },
      preferences: {
        peakHourRanges: ['09:00-12:00'],
        energyLevel: 'high',
      },
    });

    expect(context.tasks).toHaveLength(2);
    expect(context.projects).toHaveLength(1);
    expect(context.projects[0].executionMode).toBe('sequential');
    expect(context.settings.weeklyTargetMinutes).toBe(900);
    expect(context.preferences.peakHourRanges).toEqual(['09:00-12:00']);
    expect(context.currentDate).toBe('2026-08-04');
    expect(context.currentTimeMinutes).toBe(630);
    expect(context.timezone).toBe('UTC');
    expect(context.constraints.workingHours).toEqual({ startMinutes: 540, endMinutes: 1080 });
    expect(context.commitments.length).toBeGreaterThan(0);
    expect(context.commitments.some((c) => c.title === 'Standup')).toBe(true);
  });

  it('marks sequential project tasks as blocked except the first incomplete', () => {
    const context = buildExecutionContext({
      now: new Date('2026-08-04T12:00:00Z'),
      timezone: 'UTC',
      tasks: [
        { id: 'a', title: 'First', projectId: 'p1', sortOrder: 1 },
        { id: 'b', title: 'Second', projectId: 'p1', sortOrder: 2 },
      ],
      projects: [{ id: 'p1', name: 'Seq', executionMode: 'sequential', taskIds: ['a', 'b'] }],
    });

    const first = context.tasks.find((t) => t.id === 'a');
    const second = context.tasks.find((t) => t.id === 'b');

    expect(first?.isBlocked).toBeFalsy();
    expect(second?.isBlocked).toBe(true);
    expect(second?.blockedByTaskId).toBe('a');
  });

  it('keeps completed tasks in the context', () => {
    const context = buildExecutionContext({
      tasks: [
        { id: 'done', title: 'Done task', status: 'completed', completed: true },
        { id: 'todo', title: 'Todo task' },
      ],
    });

    expect(context.tasks).toHaveLength(2);
    expect(context.tasks.find((t) => t.id === 'done')?.status).toBe('completed');
  });
});
