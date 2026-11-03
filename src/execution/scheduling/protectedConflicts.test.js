import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { runSchedulerV1 } from './schedulerV1.js';
import { rangesOverlapMinutes } from './utils.js';
import { dedupeConstraintConflicts } from './conflictPolicy.js';
import { insertCommitments } from './passes/insertCommitments.js';
import { normalizeGoogleCalendarEvent } from '../input/normalizers/normalizeCommitment.js';
import {
  getAuthoritativeCalendarTimes,
  mergeSyncedCalendarEvent,
  withCalendarTimeProposal,
} from '../../services/calendarAuthority.js';
import {
  applyAutomaticPlacementSnapshot,
  buildRevertedScheduleFields,
} from '../../services/syncScheduledPlacements.js';
import { getConflictResolutionOptions } from '../../services/timetableConflicts.js';

const BASE = '2026-08-04';

function gcal(id, title, startMinutes, endMinutes) {
  return {
    id,
    externalEventId: id,
    calendarId: 'primary',
    title,
    start: `${BASE}T00:00:00.000Z`,
    end: `${BASE}T00:00:00.000Z`,
    eventDate: BASE,
    startMinutes,
    endMinutes,
    sourceType: 'google_calendar',
    htmlLink: `https://calendar.google.com/event?eid=${id}`,
    syncedAt: '2026-08-04T10:00:00.000Z',
  };
}

function anchor(id, title, startTime, endTime, rigidityLevel, daysOfWeek = [0, 1, 2, 3, 4, 5, 6]) {
  return { id, title, startTime, endTime, daysOfWeek, rigidityLevel };
}

function ctx(overrides = {}) {
  return validateExecutionContext(buildExecutionContext({
    now: new Date(`${BASE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', bufferMinutes: 10 },
    tasks: [],
    ...overrides,
  }));
}

function named(result, title) {
  return result.timeline.blocks.filter((block) => block.title === title);
}

function calendarBlocks(result) {
  return result.timeline.blocks.filter((block) => (
    block.type === ExecutionBlockType.COMMITMENT
    && (block.category === 'calendar' || String(block.source ?? '').includes('google'))
  ));
}

describe('protected conflict policy', () => {
  it('A. fixed commitment + flexible task → task moves, commitment unchanged', () => {
    const result = runSchedulerV1(ctx({
      recurringAnchors: [anchor('school', 'School', '08:00', '16:30', 'hard')],
      tasks: [{
        id: 'ml',
        title: 'Implement phase 1 of ML project',
        priority: 5,
        estimatedDuration: 60,
        deadline: BASE,
      }],
    }));
    const school = named(result, 'School').find((block) => block.dateKey === BASE);
    expect(school).toMatchObject({ startMinutes: 8 * 60, endMinutes: 16 * 60 + 30 });
    const task = result.timeline.blocks.find((block) => block.taskId === 'ml');
    expect(task).toBeTruthy();
    expect(rangesOverlapMinutes(task, school)).toBe(false);
    expect(task.startMinutes).toBeGreaterThanOrEqual(school.endMinutes);
  });

  it('B. Google Calendar + flexible task → task moves, calendar unchanged', () => {
    const event = gcal('doc', 'Doctor Appointment', 18 * 60 + 30, 19 * 60 + 30);
    const snapshot = structuredClone(event);
    const result = runSchedulerV1(ctx({
      googleCalendarEvents: [event],
      tasks: [{
        id: 'rp',
        title: 'Send RP to professors',
        priority: 4,
        estimatedDuration: 60,
        deadline: BASE,
      }],
    }));
    const calendar = calendarBlocks(result)[0];
    expect(calendar.startMinutes).toBe(18 * 60 + 30);
    expect(calendar.endMinutes).toBe(19 * 60 + 30);
    const task = result.timeline.blocks.find((block) => block.taskId === 'rp');
    expect(task).toBeTruthy();
    expect(rangesOverlapMinutes(task, calendar)).toBe(false);
    expect(event).toEqual(snapshot);
  });

  it('C. Google Calendar + fixed commitment → neither moved/deleted, one user conflict', () => {
    const event = gcal('doc', 'Doctor Appointment', 19 * 60 + 30, 20 * 60 + 30);
    const result = runSchedulerV1(ctx({
      googleCalendarEvents: [event],
      recurringAnchors: [anchor('bball', 'Basketball', '19:00', '20:45', 'hard')],
    }));
    const basketball = named(result, 'Basketball').find((block) => block.dateKey === BASE);
    const calendar = calendarBlocks(result).find((block) => block.dateKey === BASE);
    expect(basketball).toMatchObject({ startMinutes: 19 * 60, endMinutes: 20 * 60 + 45 });
    expect(calendar).toMatchObject({ startMinutes: 19 * 60 + 30, endMinutes: 20 * 60 + 30 });
    expect(rangesOverlapMinutes(basketball, calendar)).toBe(true);
    const conflicts = result.constraintConflicts.filter((c) => c.requiresUserDecision);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].message).toMatch(/Nothing was changed/);
    expect(conflicts[0].message).toMatch(/Basketball/);
  });

  it('D. two overlapping fixed commitments → neither deleted, one unresolved conflict', () => {
    const result = runSchedulerV1(ctx({
      recurringAnchors: [
        anchor('school', 'School', '08:00', '16:30', 'hard'),
        anchor('bball', 'Basketball', '16:00', '17:00', 'hard'),
      ],
    }));
    const school = named(result, 'School').find((block) => block.dateKey === BASE);
    const basketball = named(result, 'Basketball').find((block) => block.dateKey === BASE);
    expect(school.startMinutes).toBe(8 * 60);
    expect(basketball.startMinutes).toBe(16 * 60);
    expect(rangesOverlapMinutes(school, basketball)).toBe(true);
    expect(result.constraintConflicts.filter((c) => c.code === 'commitment.fixed_overlap')).toHaveLength(1);
  });

  it('E. protected overlap with no free slot still keeps the commitment once', () => {
    const result = runSchedulerV1(ctx({
      horizonDays: 1,
      googleCalendarEvents: [gcal('block', 'Locked day', 8 * 60, 20 * 60)],
      recurringAnchors: [anchor('gym', 'Gym', '12:00', '13:00', 'hard', [2])],
    }), { horizonDays: 1 });
    const gym = named(result, 'Gym');
    expect(gym.some((block) => block.dateKey === BASE && block.startMinutes === 12 * 60)).toBe(true);
    const unresolved = result.constraintConflicts.filter((c) => (
      c.code === 'calendar.fixed_commitment_overlap'
    ));
    expect(unresolved).toHaveLength(1);
  });

  it('F. automatic task reschedule preserves previous times and can revert', () => {
    const task = {
      id: 'ml',
      scheduledStart: '2026-08-04T14:00:00.000Z',
      scheduledEnd: '2026-08-04T15:00:00.000Z',
    };
    const moved = applyAutomaticPlacementSnapshot(task, {
      scheduledStart: '2026-08-04T16:30:00.000Z',
      scheduledEnd: '2026-08-04T17:30:00.000Z',
    });
    expect(moved.scheduledStart).toBe('2026-08-04T16:30:00.000Z');
    expect(moved.previousScheduledStart).toBe('2026-08-04T14:00:00.000Z');
    expect(moved.previousScheduledEnd).toBe('2026-08-04T15:00:00.000Z');
    expect(moved.scheduleChangeReason).toBe('automatic_conflict_resolution');
    const reverted = buildRevertedScheduleFields(moved);
    expect(reverted.scheduledStart).toBe('2026-08-04T14:00:00.000Z');
    expect(reverted.scheduledEnd).toBe('2026-08-04T15:00:00.000Z');
    expect(reverted.previousScheduledStart).toBeNull();
  });

  it('G. a Calendar time proposal does not change the stored authoritative interval', () => {
    const event = gcal('meet', 'Meeting', 18 * 60, 19 * 60);
    const proposed = withCalendarTimeProposal(event, {
      startMinutes: 19 * 60,
      endMinutes: 20 * 60,
    });
    expect(getAuthoritativeCalendarTimes(proposed).startMinutes).toBe(18 * 60);
    expect(proposed.startMinutes).toBe(18 * 60);
    expect(proposed.timeProposal.startMinutes).toBe(19 * 60);
    expect(proposed.timeProposal.label).toBe('Suggested change');
    const normalized = normalizeGoogleCalendarEvent(proposed);
    expect(normalized[0].startMinutes).toBe(18 * 60);
    expect(normalized[0].endMinutes).toBe(19 * 60);
  });

  it('H. repeating the same overlap does not duplicate conflict records', () => {
    const context = ctx({
      googleCalendarEvents: [gcal('doc', 'Doctor Appointment', 18 * 60, 19 * 60)],
      recurringAnchors: [anchor('gym', 'Gym', '18:00', '19:00', 'hard')],
    });
    const first = insertCommitments(context).constraintConflicts;
    const second = insertCommitments(context).constraintConflicts;
    const merged = dedupeConstraintConflicts([...first, ...second, ...first]);
    const overlap = merged.filter((c) => c.code === 'calendar.fixed_commitment_overlap');
    expect(overlap).toHaveLength(1);
  });

  it('I. a later Calendar sync overwrites stale local proposals', () => {
    const previous = withCalendarTimeProposal(
      gcal('meet', 'Meeting', 18 * 60, 19 * 60),
      { startMinutes: 19 * 60, endMinutes: 20 * 60 }
    );
    const synced = gcal('meet', 'Meeting', 18 * 60 + 15, 19 * 60 + 15);
    synced.syncedAt = '2026-08-04T12:00:00.000Z';
    const merged = mergeSyncedCalendarEvent(previous, synced);
    expect(merged.startMinutes).toBe(18 * 60 + 15);
    expect(merged.endMinutes).toBe(19 * 60 + 15);
    expect(merged.timeProposal.startMinutes).toBe(19 * 60);
    const normalized = normalizeGoogleCalendarEvent(merged);
    expect(normalized[0].startMinutes).toBe(18 * 60 + 15);
  });

  it('does not offer skip or reschedule actions for Google Calendar events', () => {
    const options = getConflictResolutionOptions({
      kind: 'fixed',
      sourceType: 'google_calendar',
      title: 'Doctor Appointment',
    });
    expect(options.skip).toBe(false);
    expect(options.reschedule).toBe(false);
    expect(options.moveAfter).toBe(false);
    expect(options.resolveInGoogleCalendar).toBe(true);
  });
});
