import { describe, expect, it } from 'vitest';
import { runSchedule } from '../execution/engine/runSchedule.js';
import { baseScheduleInput } from '../execution/__fixtures__/scheduleInputs.js';
import { buildScheduleInputSignature } from './scheduleInputSignature.js';

const BASE = '2026-08-04';

function inputWithCommitment(overrides = {}) {
  return baseScheduleInput({
    tasks: [{
      id: 't1',
      title: 'Work',
      priority: 5,
      estimatedDuration: 30,
      deadline: BASE,
    }],
    userBlocks: [{
      id: 'gym',
      title: 'Gym',
      dateKey: BASE,
      eventDate: BASE,
      startMinutes: 17 * 60,
      endMinutes: 18 * 60,
      rigidityLevel: 'hard',
      updatedAt: '2026-08-04T10:00:00.000Z',
    }],
    ...overrides,
  });
}

describe('buildScheduleInputSignature', () => {
  it('changes when a commitment is moved without changing collection length', () => {
    const before = inputWithCommitment();
    const after = inputWithCommitment({
      userBlocks: [{
        ...before.userBlocks[0],
        startMinutes: 19 * 60,
        endMinutes: 20 * 60,
        updatedAt: '2026-08-04T10:05:00.000Z',
      }],
    });
    expect(before.userBlocks).toHaveLength(after.userBlocks.length);
    expect(buildScheduleInputSignature(before)).not.toBe(buildScheduleInputSignature(after));
  });

  it('changes when an occurrence is skipped', () => {
    const before = inputWithCommitment({
      recurringAnchors: [{
        id: 'physics',
        title: 'Physics',
        startTime: '17:00',
        endTime: '18:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        skippedDates: [],
      }],
    });
    const after = {
      ...before,
      recurringAnchors: [{ ...before.recurringAnchors[0], skippedDates: [BASE] }],
    };
    expect(buildScheduleInputSignature(before)).not.toBe(buildScheduleInputSignature(after));
  });

  it('changes when a commitment time override is stored', () => {
    const before = inputWithCommitment({
      recurringAnchors: [{
        id: 'physics',
        title: 'Physics',
        startTime: '17:00',
        endTime: '18:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        occurrenceOverrides: {},
      }],
    });
    const after = {
      ...before,
      recurringAnchors: [{
        ...before.recurringAnchors[0],
        occurrenceOverrides: { [BASE]: { startMinutes: 19 * 60, endMinutes: 20 * 60 } },
      }],
    };
    expect(buildScheduleInputSignature(before)).not.toBe(buildScheduleInputSignature(after));
  });

  it('includes Google and Outlook events independently in the same signature', () => {
    const googleOnly = inputWithCommitment({
      googleCalendarEvents: [{
        id: 'g1',
        externalEventId: 'g1',
        sourceType: 'google_calendar',
        eventDate: BASE,
        startMinutes: 16 * 60,
        endMinutes: 17 * 60,
      }],
    });
    const both = {
      ...googleOnly,
      microsoftCalendarEvents: [{
        id: 'm1',
        externalEventId: 'm1',
        sourceType: 'microsoft_calendar',
        eventDate: BASE,
        startMinutes: 10 * 60,
        endMinutes: 11 * 60,
      }],
    };
    expect(buildScheduleInputSignature(googleOnly)).not.toBe(buildScheduleInputSignature(both));
    expect(buildScheduleInputSignature(both)).toContain('google_calendar');
    expect(buildScheduleInputSignature(both)).toContain('microsoft_calendar');
  });

  it('ignores description and checklist edits so the timetable is not rebuilt', () => {
    const before = inputWithCommitment();
    const after = {
      ...before,
      tasks: [{
        ...before.tasks[0],
        description: '<p>Notes</p>',
        subtasks: [{ id: 'c1', title: 'Step', completed: false, order: 0 }],
      }],
    };
    expect(buildScheduleInputSignature(before)).toBe(buildScheduleInputSignature(after));
  });
});

describe('signature stability as the clock advances', () => {
  const liveInput = (targetDate, overrides = {}) => ({
    tasks: [{ id: 't1', title: 'Work', priority: 3, estimatedDuration: 60, updatedAt: '2026-08-04T09:00:00.000Z' }],
    recurringAnchors: [{ id: 'gym', title: 'Gym', startTime: '18:00', endTime: '19:00', daysOfWeek: [1, 3, 5] }],
    settings: { workingHoursStart: '08:00' },
    targetDate,
    weekStart: new Date(2026, 7, 3),
    ...overrides,
  });

  it('is stable for every minute and second inside one scheduling interval', () => {
    const signatures = new Set([
      new Date(2026, 7, 5, 10, 6, 0),
      new Date(2026, 7, 5, 10, 7, 13),
      new Date(2026, 7, 5, 10, 9, 59, 999),
      new Date(2026, 7, 5, 10, 10, 0),
    ].map((date) => buildScheduleInputSignature(liveInput(date))));
    expect(signatures.size).toBe(1);
  });

  it('changes when the clock enters the next interval', () => {
    expect(buildScheduleInputSignature(liveInput(new Date(2026, 7, 5, 10, 10))))
      .not.toBe(buildScheduleInputSignature(liveInput(new Date(2026, 7, 5, 10, 11))));
  });

  it('changes at midnight', () => {
    expect(buildScheduleInputSignature(liveInput(new Date(2026, 7, 5, 23, 59, 30))))
      .not.toBe(buildScheduleInputSignature(liveInput(new Date(2026, 7, 6, 0, 0, 5))));
  });

  it('does not depend on which week the timetable is showing', () => {
    const now = new Date(2026, 7, 5, 10, 7);
    expect(buildScheduleInputSignature(liveInput(now)))
      .toBe(buildScheduleInputSignature(liveInput(now, { weekStart: new Date(2026, 7, 17) })));
  });

  it('ignores placement fields written back by placement sync', () => {
    const now = new Date(2026, 7, 5, 10, 7);
    const before = liveInput(now);
    const after = liveInput(now, {
      tasks: [{
        ...before.tasks[0],
        scheduledStart: '2026-08-05T10:10:00.000Z',
        scheduledEnd: '2026-08-05T11:10:00.000Z',
        updatedAt: '2026-08-05T10:07:30.000Z',
      }],
    });
    expect(buildScheduleInputSignature(after)).toBe(buildScheduleInputSignature(before));
  });

  it.each([
    ['task duration', (input) => ({ ...input, tasks: [{ ...input.tasks[0], estimatedDuration: 90 }] })],
    ['task completion', (input) => ({ ...input, tasks: [{ ...input.tasks[0], completed: true }] })],
    ['task title', (input) => ({ ...input, tasks: [{ ...input.tasks[0], title: 'Renamed' }] })],
    ['a new task', (input) => ({ ...input, tasks: [...input.tasks, { id: 't2', title: 'New', estimatedDuration: 30 }] })],
    ['subtask durations', (input) => ({
      ...input,
      tasks: [{ ...input.tasks[0], subtasks: [{ id: 's1', title: 'Part', estimatedDuration: 20, completed: false }] }],
    })],
    ['recurring days without updatedAt', (input) => ({
      ...input,
      recurringAnchors: [{ ...input.recurringAnchors[0], daysOfWeek: [2, 4] }],
    })],
    ['commitment title', (input) => ({
      ...input,
      recurringAnchors: [{ ...input.recurringAnchors[0], title: 'Swim' }],
    })],
    ['a one-off event', (input) => ({
      ...input,
      oneOffEvents: [{ id: 'exam', title: 'Exam', start: '2026-08-20T14:00:00.000Z', end: '2026-08-20T15:00:00.000Z' }],
    })],
    ['availability settings', (input) => ({ ...input, settings: { workingHoursStart: '09:00' } })],
    ['energy', (input) => ({ ...input, currentEnergy: 'low' })],
  ])('changes for a genuine input change: %s', (_label, change) => {
    const before = liveInput(new Date(2026, 7, 5, 10, 7));
    expect(buildScheduleInputSignature(change(before))).not.toBe(buildScheduleInputSignature(before));
  });
});

describe('schedule regeneration after conflict resolution', () => {
  it('recomputes block times from the engine when commitment minutes change', () => {
    const before = inputWithCommitment();
    const after = inputWithCommitment({
      userBlocks: [{
        ...before.userBlocks[0],
        startMinutes: 19 * 60,
        endMinutes: 20 * 60,
        updatedAt: '2026-08-04T10:05:00.000Z',
      }],
    });

    expect(buildScheduleInputSignature(before)).not.toBe(buildScheduleInputSignature(after));

    const beforeResult = runSchedule(before);
    const afterResult = runSchedule(after);
    const gymBefore = beforeResult.timeline.blocks.find((block) => block.title === 'Gym' && block.dateKey === BASE);
    const gymAfter = afterResult.timeline.blocks.find((block) => block.title === 'Gym' && block.dateKey === BASE);
    expect(gymBefore.startMinutes).toBe(17 * 60);
    expect(gymAfter.startMinutes).toBe(19 * 60);
    expect(gymAfter.sourceType).not.toBe('google_calendar');
    expect(gymAfter.sourceType).not.toBe('microsoft_calendar');
  });

  it('keeps overlapping Google and Outlook events when regenerating', () => {
    const input = inputWithCommitment({
      userBlocks: [],
      googleCalendarEvents: [{
        id: 'g1',
        title: 'Physics class',
        start: `${BASE}T00:00:00.000Z`,
        end: `${BASE}T00:00:00.000Z`,
        sourceType: 'google_calendar',
        eventDate: BASE,
        startMinutes: 16 * 60,
        endMinutes: 17 * 60,
      }],
      microsoftCalendarEvents: [{
        id: 'm1',
        title: 'Office hours',
        start: `${BASE}T00:00:00.000Z`,
        end: `${BASE}T00:00:00.000Z`,
        sourceType: 'microsoft_calendar',
        eventDate: BASE,
        startMinutes: 16 * 60 + 30,
        endMinutes: 17 * 60 + 30,
      }],
    });
    const result = runSchedule(input);
    const google = result.timeline.blocks.find((block) => block.title === 'Physics class');
    const outlook = result.timeline.blocks.find((block) => block.title === 'Office hours');
    expect(google?.sourceType).toBe('google_calendar');
    expect(outlook?.sourceType).toBe('microsoft_calendar');
    expect(google.startMinutes).toBe(16 * 60);
    expect(outlook.startMinutes).toBe(16 * 60 + 30);
  });
});
