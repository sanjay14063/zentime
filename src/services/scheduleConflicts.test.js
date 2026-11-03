import { describe, expect, it, beforeEach } from 'vitest';
import { buildExecutionContext } from '../execution/input/buildExecutionContext.js';
import { validateExecutionContext } from '../execution/validation/validateExecutionContext.js';
import { runSchedulerV1 } from '../execution/scheduling/schedulerV1.js';
import {
  SCHEDULE_CONFLICT_RESOLUTION,
  SCHEDULE_CONFLICT_STATUS,
  canRescheduleCommitment,
  clearRemindLater,
  dismissConflictsForProvider,
  fromConstraintConflict,
  isCalendarSchedulingConflict,
  markConflictResolved,
  markDecideLater,
  mergeScheduleConflicts,
  newlyDetectedIds,
  readRemindLater,
  remindLaterStorageKey,
  shouldSurfaceLaunchRecovery,
  unresolvedConflictAttentionLabel,
  unresolvedConflicts,
  validateChosenCommitmentTime,
  buildChosenPlacement,
  commitmentDurationMinutes,
  applyChosenCommitmentTime,
  writeRemindLater,
} from './scheduleConflicts.js';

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
  };
}

function outlook(id, title, startMinutes, endMinutes) {
  return {
    id,
    externalEventId: id,
    calendarId: 'outlook-primary',
    title,
    start: `${BASE}T00:00:00.000Z`,
    end: `${BASE}T00:00:00.000Z`,
    eventDate: BASE,
    startMinutes,
    endMinutes,
    sourceType: 'microsoft_calendar',
  };
}

function ctx(overrides = {}) {
  return validateExecutionContext(buildExecutionContext({
    now: new Date(`${BASE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', bufferMinutes: 10 },
    tasks: [{ id: 't1', title: 'Work', priority: 5, estimatedDuration: 30, deadline: BASE }],
    ...overrides,
  }));
}

function detectedFrom(result) {
  return (result.constraintConflicts ?? [])
    .map((item) => fromConstraintConflict(item, '2026-08-04T10:00:00.000Z'))
    .filter(Boolean);
}

describe('schedule conflict model', () => {
  it('maps a Google Calendar vs ZenTime overlap to a structured unresolved conflict', () => {
    const result = runSchedulerV1(ctx({
      googleCalendarEvents: [gcal('g1', 'Maths tuition', 17 * 60 + 30, 18 * 60 + 30)],
      recurringAnchors: [{
        id: 'physics',
        title: 'Physics revision',
        startTime: '17:00',
        endTime: '18:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        rigidityLevel: 'hard',
      }],
    }));
    const detected = detectedFrom(result);
    expect(detected).toHaveLength(1);
    expect(detected[0]).toMatchObject({
      provider: 'google',
      eventTitle: 'Maths tuition',
      commitmentTitle: 'Physics revision',
      status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED,
      commitmentStartMinutes: 17 * 60,
      eventStartMinutes: 17 * 60 + 30,
    });
    expect(detected[0].externalEventId).toBeTruthy();
    expect(detected[0].commitmentId).toBe('physics');
    expect(canRescheduleCommitment(detected[0])).toBe(true);
  });

  it('maps a Microsoft/Outlook vs ZenTime overlap with the same model', () => {
    const result = runSchedulerV1(ctx({
      microsoftCalendarEvents: [outlook('m1', 'Maths tuition', 17 * 60 + 30, 18 * 60 + 30)],
      recurringAnchors: [{
        id: 'physics',
        title: 'Physics revision',
        startTime: '17:00',
        endTime: '18:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        rigidityLevel: 'hard',
      }],
    }));
    const detected = detectedFrom(result);
    expect(detected[0].provider).toBe('microsoft');
    expect(detected[0].kind).toBe('calendar-commitment');
    expect(detected[0].eventTitle).toBe('Maths tuition');
  });

  it('does not treat auto-moved flexible items as unresolved user conflicts', () => {
    expect(isCalendarSchedulingConflict({
      type: 'calendar-commitment',
      requiresUserDecision: false,
      calendarEventId: 'g1',
    })).toBe(false);
    expect(fromConstraintConflict({
      type: 'calendar-commitment',
      requiresUserDecision: false,
      id: 'x',
      calendarEventId: 'g1',
    })).toBeNull();
  });

  it('does not treat sync/network errors as scheduling conflicts', () => {
    expect(fromConstraintConflict({
      type: 'error',
      message: 'Missing or insufficient permissions',
      requiresUserDecision: true,
    })).toBeNull();
  });

  it('persists Decide later as unresolved and keeps it after a duplicate sync', () => {
    const detected = [{
      id: 'c1',
      kind: 'calendar-commitment',
      provider: 'google',
      eventTitle: 'Maths tuition',
      commitmentTitle: 'Physics revision',
      status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED,
      detectedAt: '2026-08-04T10:00:00.000Z',
    }];
    const first = mergeScheduleConflicts({}, detected, '2026-08-04T10:00:00.000Z');
    const later = markDecideLater(first, 'c1');
    expect(later.c1.status).toBe(SCHEDULE_CONFLICT_STATUS.UNRESOLVED);
    expect(later.c1.resolution).toBe(SCHEDULE_CONFLICT_RESOLUTION.DECIDE_LATER);
    const second = mergeScheduleConflicts(later, detected, '2026-08-04T11:00:00.000Z');
    expect(Object.keys(second)).toHaveLength(1);
    expect(second.c1.status).toBe(SCHEDULE_CONFLICT_STATUS.UNRESOLVED);
    expect(newlyDetectedIds(later, second)).toEqual([]);
  });

  it('does not recreate a resolved conflict on refresh', () => {
    const detected = [{
      id: 'c1',
      kind: 'calendar-commitment',
      provider: 'microsoft',
      status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED,
      eventTitle: 'Lecture',
      commitmentTitle: 'Gym',
      detectedAt: '2026-08-04T10:00:00.000Z',
    }];
    const stored = markConflictResolved(
      mergeScheduleConflicts({}, detected),
      'c1',
      SCHEDULE_CONFLICT_RESOLUTION.KEEP_COMMITMENT,
    );
    const refreshed = mergeScheduleConflicts(stored, detected);
    expect(refreshed.c1.status).toBe(SCHEDULE_CONFLICT_STATUS.RESOLVED);
    expect(refreshed.c1.resolution).toBe(SCHEDULE_CONFLICT_RESOLUTION.KEEP_COMMITMENT);
    expect(unresolvedConflicts(refreshed)).toHaveLength(0);
  });

  it('queues multiple new conflicts without duplicating ids', () => {
    const detected = [
      { id: 'a', status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED, provider: 'google', detectedAt: '1' },
      { id: 'b', status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED, provider: 'microsoft', detectedAt: '2' },
    ];
    const next = mergeScheduleConflicts({}, detected);
    expect(newlyDetectedIds({}, next)).toEqual(['a', 'b']);
    expect(newlyDetectedIds(next, mergeScheduleConflicts(next, detected))).toEqual([]);
  });

  it('marks Keep calendar / Keep commitment as resolved without touching external ids', () => {
    const detected = {
      c1: {
        id: 'c1',
        provider: 'google',
        externalEventId: 'evt-9',
        commitmentId: 'physics',
        kind: 'calendar-commitment',
        status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED,
      },
    };
    const keptCalendar = markConflictResolved(detected, 'c1', SCHEDULE_CONFLICT_RESOLUTION.KEEP_CALENDAR);
    expect(keptCalendar.c1.externalEventId).toBe('evt-9');
    expect(keptCalendar.c1.status).toBe(SCHEDULE_CONFLICT_STATUS.RESOLVED);
    const keptCommitment = markConflictResolved(detected, 'c1', SCHEDULE_CONFLICT_RESOLUTION.KEEP_COMMITMENT);
    expect(keptCommitment.c1.externalEventId).toBe('evt-9');
  });

  it('keeps unresolved conflicts across a simulated logout/login (stored map is the source of truth)', () => {
    const stored = mergeScheduleConflicts({}, [{
      id: 'c1',
      status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED,
      provider: 'google',
      detectedAt: '2026-08-04T10:00:00.000Z',
    }]);
    const afterLogin = stored;
    expect(unresolvedConflicts(afterLogin)).toHaveLength(1);
  });

  it('clears only the disconnected provider', () => {
    const stored = {
      g: { id: 'g', provider: 'google', status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED },
      m: { id: 'm', provider: 'microsoft', status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED },
    };
    const next = dismissConflictsForProvider(stored, 'google');
    expect(next.g.status).toBe(SCHEDULE_CONFLICT_STATUS.RESOLVED);
    expect(next.g.resolution).toBe(SCHEDULE_CONFLICT_RESOLUTION.PROVIDER_DISCONNECTED);
    expect(next.m.status).toBe(SCHEDULE_CONFLICT_STATUS.UNRESOLVED);
  });

  it('uses a session remind-later flag that logout can clear without dropping stored conflicts', () => {
    const session = new Map();
    globalThis.window = globalThis;
    globalThis.sessionStorage = {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, String(value)),
      removeItem: (key) => { session.delete(key); },
    };
    writeRemindLater('uid-a', true);
    expect(readRemindLater('uid-a')).toBe(true);
    expect(remindLaterStorageKey('uid-a')).toBe('zentime.scheduleConflictRemindLater.uid-a');
    clearRemindLater('uid-a');
    expect(readRemindLater('uid-a')).toBe(false);
  });

  it('labels unresolved conflicts for the persistent attention indicator', () => {
    expect(unresolvedConflictAttentionLabel(0)).toBeNull();
    expect(unresolvedConflictAttentionLabel(1)).toBe('1 scheduling conflict needs your attention');
    expect(unresolvedConflictAttentionLabel(2)).toBe('2 scheduling conflicts need your attention');
  });

  it('surfaces stored unresolved conflicts on a new launch, not after a same-visit snooze', () => {
    expect(shouldSurfaceLaunchRecovery({
      loaded: true,
      unresolvedCount: 2,
      alreadySurfaced: false,
      snoozedThisVisit: false,
    })).toBe(true);
    expect(shouldSurfaceLaunchRecovery({
      loaded: true,
      unresolvedCount: 2,
      alreadySurfaced: true,
      snoozedThisVisit: false,
    })).toBe(false);
    expect(shouldSurfaceLaunchRecovery({
      loaded: true,
      unresolvedCount: 2,
      alreadySurfaced: false,
      snoozedThisVisit: true,
    })).toBe(false);
    expect(shouldSurfaceLaunchRecovery({
      loaded: false,
      unresolvedCount: 2,
    })).toBe(false);
    expect(shouldSurfaceLaunchRecovery({
      loaded: true,
      unresolvedCount: 0,
    })).toBe(false);
  });

  it('does not treat two external calendar overlaps as a user-resolvable conflict', () => {
    const result = runSchedulerV1(ctx({
      googleCalendarEvents: [gcal('g1', 'Physics class', 16 * 60, 17 * 60)],
      microsoftCalendarEvents: [outlook('m1', 'Office hours', 16 * 60 + 30, 17 * 60 + 30)],
    }));
    const detected = detectedFrom(result);
    expect(result.constraintConflicts.some((item) => item.bothExternal)).toBe(true);
    expect(detected).toHaveLength(0);
    expect(fromConstraintConflict({
      type: 'calendar-commitment',
      requiresUserDecision: true,
      bothExternal: true,
      calendarEventId: 'g1',
      id: 'ext',
    })).toBeNull();
  });
});

describe('chosen commitment time', () => {
  const conflict = {
    id: 'c1',
    kind: 'calendar-commitment',
    commitmentId: 'basketball',
    commitmentTitle: 'Basketball',
    commitmentStartMinutes: 19 * 60,
    commitmentEndMinutes: 20 * 60 + 45,
    dateKey: BASE,
    provider: 'google',
    eventTitle: 'Dinner',
  };

  it('preserves duration and snaps start onto the 5-minute grid', () => {
    const placement = buildChosenPlacement(conflict, BASE, 17 * 60 + 32);
    expect(commitmentDurationMinutes(conflict)).toBe(105);
    expect(placement.startMinutes).toBe(17 * 60 + 35);
    expect(placement.endMinutes - placement.startMinutes).toBe(105);
  });

  it('allows a chosen time that only overlaps a movable task', () => {
    const check = validateChosenCommitmentTime({
      conflict,
      dateKey: BASE,
      startMinutes: 17 * 60,
      weekBlocks: {
        2: [{
          id: 'task-a',
          title: 'Task A',
          startMinutes: 17 * 60,
          endMinutes: 18 * 60,
          sourceType: 'task',
          taskId: 't1',
          kind: 'task',
        }],
      },
    });
    expect(check.ok).toBe(true);
    expect(check.placement.startMinutes).toBe(17 * 60);
  });

  it('rejects a chosen time that overlaps another commitment', () => {
    const check = validateChosenCommitmentTime({
      conflict,
      dateKey: BASE,
      startMinutes: 17 * 60,
      weekBlocks: {
        2: [{
          id: 'dinner',
          title: 'Family dinner',
          startMinutes: 17 * 60,
          endMinutes: 18 * 60,
          sourceType: 'commitment',
          isUserTimetableEvent: true,
          rigidityLevel: 'hard',
        }],
      },
    });
    expect(check.ok).toBe(false);
    expect(check.reason).toBe('commitment');
  });

  it('rejects a chosen time that overlaps an external calendar event', () => {
    const check = validateChosenCommitmentTime({
      conflict,
      dateKey: BASE,
      startMinutes: 17 * 60,
      weekBlocks: {
        2: [{
          id: 'g2',
          title: 'Office hours',
          startMinutes: 17 * 60,
          endMinutes: 18 * 60,
          sourceType: 'google_calendar',
        }],
      },
    });
    expect(check.ok).toBe(false);
    expect(check.reason).toBe('calendar');
  });

  it('does not persist when the chosen time is invalid', async () => {
    await expect(applyChosenCommitmentTime({
      conflict,
      dateKey: BASE,
      startMinutes: 17 * 60,
      weekBlocks: {
        2: [{
          id: 'g2',
          title: 'Office hours',
          startMinutes: 17 * 60,
          endMinutes: 18 * 60,
          sourceType: 'google_calendar',
        }],
      },
    })).rejects.toMatchObject({ code: 'conflict/calendar' });
  });
});

describe('immediate presentation helpers', () => {
  it('treats first detection as an immediate presentation queue', () => {
    const detected = [{ id: 'c1', status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED, detectedAt: 't0' }];
    const next = mergeScheduleConflicts({}, detected);
    expect(newlyDetectedIds({}, next)).toEqual(['c1']);
  });
});
