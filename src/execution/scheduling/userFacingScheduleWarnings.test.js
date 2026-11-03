import { describe, expect, it } from 'vitest';
import { runSchedule } from '../engine/runSchedule.js';
import { toLegacyWeeklyPlan } from '../adapters/timelineAdapter.js';
import { isUserFacingConstraintWarning } from './conflictPolicy.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';

const BASE = '2026-08-04';

function schoolAnchor() {
  return {
    id: 'school',
    title: 'School',
    startTime: '08:00',
    endTime: '15:00',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    rigidityLevel: 'hard',
  };
}

function gcal(id, title, startMinutes, endMinutes) {
  return {
    id,
    externalEventId: id,
    title,
    start: `${BASE}T00:00:00.000Z`,
    end: `${BASE}T00:00:00.000Z`,
    eventDate: BASE,
    startMinutes,
    endMinutes,
    sourceType: 'google_calendar',
  };
}

describe('user-facing scheduling warnings', () => {
  it('does not warn when tasks are placed after an existing fixed commitment', () => {
    const result = runSchedule({
      now: new Date(`${BASE}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      recurringAnchors: [schoolAnchor()],
      tasks: [
        { id: 't1', title: 'Prepare presentation slides', estimatedDuration: 45, priority: 5 },
        { id: 't2', title: 'Review lecture notes', estimatedDuration: 30, priority: 4 },
      ],
    });

    const tasks = result.timeline.blocks.filter((block) => block.type === ExecutionBlockType.TASK);
    expect(tasks.length).toBeGreaterThan(0);

    const yieldNotes = (result.constraintConflicts ?? []).filter((item) => item.code === 'fixed.task_rescheduled');
    expect(yieldNotes.every((item) => !isUserFacingConstraintWarning(item))).toBe(true);
    expect(isUserFacingConstraintWarning({
      code: 'fixed.task_rescheduled',
      type: 'calendar-task',
      requiresUserDecision: false,
      message: 'School from 8:00 AM–3:00 PM is fixed, so Prepare presentation slides was moved to 3:00 PM.',
    })).toBe(false);

    const weekly = toLegacyWeeklyPlan(result);
    expect(weekly.warnings.some((warning) => /is fixed, so/.test(warning.message))).toBe(false);
    expect(weekly.warnings.some((warning) => /Prepare presentation slides/.test(warning.message))).toBe(false);
  });

  it('still notifies when a ZenTime commitment overlaps a calendar event', () => {
    const result = runSchedule({
      now: new Date(`${BASE}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      googleCalendarEvents: [gcal('meet', 'Team meeting', 12 * 60, 13 * 60)],
      recurringAnchors: [{
        id: 'gym',
        title: 'Gym',
        startTime: '12:00',
        endTime: '13:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        rigidityLevel: 'hard',
      }],
      tasks: [{ id: 't1', title: 'CS assignment', estimatedDuration: 60 }],
    });

    const conflicts = (result.constraintConflicts ?? []).filter((item) => item.requiresUserDecision);
    expect(conflicts.some((item) => /Gym/.test(item.message))).toBe(true);
    expect(conflicts.some((item) => isUserFacingConstraintWarning(item))).toBe(true);

    const weekly = toLegacyWeeklyPlan(result);
    expect(weekly.warnings.some((warning) => /Gym/.test(warning.message))).toBe(true);
  });

  it('still notifies when two ZenTime commitments overlap', () => {
    const result = runSchedule({
      now: new Date(`${BASE}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      userBlocks: [
        {
          id: 'class',
          title: 'Class',
          dateKey: BASE,
          eventDate: BASE,
          startMinutes: 16 * 60,
          endMinutes: 17 * 60,
          rigidityLevel: 'hard',
        },
        {
          id: 'practice',
          title: 'Practice',
          dateKey: BASE,
          eventDate: BASE,
          startMinutes: 16 * 60 + 30,
          endMinutes: 17 * 60 + 30,
          rigidityLevel: 'hard',
        },
      ],
      tasks: [{ id: 't1', title: 'Homework', estimatedDuration: 30 }],
    });

    const conflicts = (result.constraintConflicts ?? []).filter((item) => (
      item.code === 'commitment.fixed_overlap' && item.requiresUserDecision
    ));
    expect(conflicts.length).toBeGreaterThan(0);
    expect(conflicts.every((item) => isUserFacingConstraintWarning(item))).toBe(true);

    const weekly = toLegacyWeeklyPlan(result);
    expect(weekly.warnings.some((warning) => /Practice|Class/.test(warning.message))).toBe(true);
  });

  it('reports a recurring Morning Routine vs Gym overlap once, not once per weekday', () => {
    const days = [0, 1, 2].map((offset) => {
      const date = new Date(`${BASE}T00:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() + offset);
      return date.toISOString().slice(0, 10);
    });
    const result = runSchedule({
      now: new Date(`${BASE}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      horizonDays: 3,
      settings: { workingHoursStart: '06:00', workingHoursEnd: '20:00' },
      userBlocks: days.flatMap((dateKey, offset) => ([
        {
          id: `morning_${offset}`,
          title: 'Morning Routine',
          dateKey,
          eventDate: dateKey,
          startMinutes: 6 * 60,
          endMinutes: 6 * 60 + 45,
          rigidityLevel: 'hard',
          parentBlockId: 'morning',
        },
        {
          id: `gym_${offset}`,
          title: 'Gym',
          dateKey,
          eventDate: dateKey,
          startMinutes: 6 * 60,
          endMinutes: 7 * 60 + 45,
          rigidityLevel: 'hard',
          parentBlockId: 'gym',
        },
      ])),
    });

    const overlaps = (result.constraintConflicts ?? []).filter((item) => (
      item.code === 'commitment.fixed_overlap' && item.requiresUserDecision
    ));
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0].message).toMatch(/Morning Routine/);
    expect(overlaps[0].message).toMatch(/Gym/);
    expect((overlaps[0].message.match(/Nothing was changed/g) || []).length).toBe(1);

    const weekly = toLegacyWeeklyPlan(result);
    const gymWarnings = weekly.warnings.filter((warning) => /Morning Routine/.test(warning.message));
    expect(gymWarnings).toHaveLength(1);
  });
});
