import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { runSchedulerV1 } from './schedulerV1.js';
import { runSchedule } from '../engine/runSchedule.js';
import { rangesOverlapMinutes } from './utils.js';
import { toLegacyWeeklyPlan } from '../adapters/timelineAdapter.js';
import {
  CONFLICT_POLICY,
  resolveConflictPolicy,
  normalizeRigidityLevel,
} from './conflictPolicy.js';

const BASE = '2026-08-04';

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

function anchor(id, title, startTime, endTime, rigidityLevel) {
  return {
    id,
    title,
    startTime,
    endTime,
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    rigidityLevel,
  };
}

function ctx(overrides = {}) {
  return validateExecutionContext(buildExecutionContext({
    now: new Date(`${BASE}T10:00:00.000Z`),
    timezone: 'UTC',
    planFromDate: BASE,
    settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00', bufferMinutes: 10 },
    tasks: [{ id: 't1', title: 'CS assignment', priority: 5, estimatedDuration: 60, deadline: BASE }],
    ...overrides,
  }));
}

function commitmentBlocks(result) {
  return result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.COMMITMENT);
}

function taskBlocks(result) {
  return result.timeline.blocks.filter((b) => b.type === ExecutionBlockType.TASK);
}

function calendarBlocks(result) {
  return commitmentBlocks(result).filter((b) => (
    b.category === 'calendar'
    || String(b.source ?? '').includes('google')
    || String(b.source ?? '').includes('microsoft')
  ));
}

function namedBlocks(result, title) {
  return result.timeline.blocks.filter((b) => b.title === title);
}

function assertNoSolidOverlaps(result) {
  const solid = result.timeline.blocks.filter((b) => b.type !== ExecutionBlockType.BUFFER);
  for (let i = 0; i < solid.length; i += 1) {
    for (let j = i + 1; j < solid.length; j += 1) {
      const a = solid[i];
      const b = solid[j];
      if (a.dateKey !== b.dateKey) continue;
      expect(rangesOverlapMinutes(a, b), `${a.title} overlaps ${b.title}`).toBe(false);
    }
  }
}

describe('conflictPolicy mapping', () => {
  it('defaults missing rigidity to fixed and maps existing terms', () => {
    expect(resolveConflictPolicy({})).toBe(CONFLICT_POLICY.FIXED);
    expect(resolveConflictPolicy({ rigidityLevel: 'hard' })).toBe(CONFLICT_POLICY.FIXED);
    expect(resolveConflictPolicy({ rigidityLevel: 'preferred' })).toBe(CONFLICT_POLICY.PREFERRED);
    expect(resolveConflictPolicy({ rigidityLevel: 'semi-flexible' })).toBe(CONFLICT_POLICY.PREFERRED);
    expect(resolveConflictPolicy({ rigidityLevel: 'soft' })).toBe(CONFLICT_POLICY.FLEXIBLE);
    expect(resolveConflictPolicy({ sourceType: 'google_calendar', rigidityLevel: 'soft' })).toBe(CONFLICT_POLICY.FIXED);
    expect(resolveConflictPolicy({ sourceType: 'microsoft_calendar', rigidityLevel: 'soft' })).toBe(CONFLICT_POLICY.FIXED);
    expect(normalizeRigidityLevel('preferred')).toBe('preferred');
    expect(normalizeRigidityLevel('soft')).toBe('soft');
    expect(normalizeRigidityLevel(undefined)).toBe('hard');
  });
});

describe('constraint-priority scheduling', () => {
  it('1. calendar event + task → task is scheduled around the event', () => {
    const event = gcal('meet', 'Physics class', 16 * 60, 17 * 60);
    const context = ctx({
      googleCalendarEvents: [event],
      tasks: [{ id: 't1', title: 'CS assignment', priority: 5, estimatedDuration: 60, deadline: BASE }],
    });
    const snapshot = structuredClone(event);
    const result = runSchedulerV1(context);

    expect(calendarBlocks(result)[0]).toMatchObject({
      startMinutes: 16 * 60,
      endMinutes: 17 * 60,
    });
    for (const task of taskBlocks(result)) {
      expect(rangesOverlapMinutes(task, { startMinutes: 16 * 60, endMinutes: 17 * 60 })).toBe(false);
    }
    expect(event).toEqual(snapshot);
  });

  it('2. calendar event + fixed commitment → conflict surfaced, calendar untouched', () => {
    const event = gcal('meet', 'Team meeting', 12 * 60, 13 * 60);
    const context = ctx({
      googleCalendarEvents: [event],
      recurringAnchors: [anchor('gym', 'Gym', '12:00', '13:00', 'hard')],
    });
    const result = runSchedulerV1(context);
    const gym = namedBlocks(result, 'Gym');
    const calendar = calendarBlocks(result);

    expect(calendar).toHaveLength(1);
    expect(calendar[0].startMinutes).toBe(12 * 60);
    expect(gym.some((block) => (
      block.dateKey === BASE && rangesOverlapMinutes(block, calendar[0])
    ))).toBe(true);
    expect(result.constraintConflicts.filter((c) => (
      c.code === 'calendar.fixed_commitment_overlap'
    ))).toHaveLength(1);
    expect(result.constraintConflicts.some((c) => (
      /Gym/.test(c.message) && /calendar/i.test(c.message) && /Nothing was changed/.test(c.message)
    ))).toBe(true);
    expect(event.startMinutes).toBe(12 * 60);
    expect(event.endMinutes).toBe(13 * 60);
  });

  it('3. calendar event + preferred commitment → commitment moves when a slot exists', () => {
    const context = ctx({
      googleCalendarEvents: [gcal('meet', 'Team meeting', 12 * 60, 13 * 60)],
      recurringAnchors: [anchor('gym', 'Gym', '12:00', '13:00', 'preferred')],
    });
    const result = runSchedulerV1(context);
    const gym = namedBlocks(result, 'Gym');
    const calendar = calendarBlocks(result)[0];

    expect(gym.length).toBeGreaterThan(0);
    expect(gym[0].startMinutes).not.toBe(12 * 60);
    expect(rangesOverlapMinutes(gym[0], calendar)).toBe(false);
    expect(result.constraintConflicts.some((c) => /Gym/.test(c.message))).toBe(true);
  });

  it('4. calendar event + flexible commitment → commitment moves', () => {
    const context = ctx({
      googleCalendarEvents: [gcal('meet', 'Team meeting', 12 * 60, 13 * 60)],
      recurringAnchors: [anchor('gym', 'Gym', '12:00', '13:00', 'soft')],
    });
    const result = runSchedulerV1(context);
    const gym = namedBlocks(result, 'Gym')[0];
    const calendar = calendarBlocks(result)[0];

    expect(gym).toBeTruthy();
    expect(rangesOverlapMinutes(gym, calendar)).toBe(false);
    expect(gym.startMinutes).not.toBe(12 * 60);
  });

  it('5. fixed commitment + task → task moves', () => {
    const context = ctx({
      recurringAnchors: [anchor('class', 'Physics class', '16:00', '17:00', 'hard')],
    });
    const result = runSchedulerV1(context);
    const physics = namedBlocks(result, 'Physics class')[0];
    expect(physics).toMatchObject({ startMinutes: 16 * 60, endMinutes: 17 * 60 });
    for (const task of taskBlocks(result)) {
      expect(rangesOverlapMinutes(task, physics)).toBe(false);
    }
  });

  it('6. preferred commitment + task → commitment is preserved when possible', () => {
    const context = ctx({
      recurringAnchors: [anchor('gym', 'Gym', '12:00', '13:00', 'preferred')],
      tasks: [{ id: 't1', title: 'Email', priority: 3, estimatedDuration: 30 }],
    });
    const result = runSchedulerV1(context);
    const gym = namedBlocks(result, 'Gym')[0];
    expect(gym).toMatchObject({ startMinutes: 12 * 60, endMinutes: 13 * 60 });
    for (const task of taskBlocks(result)) {
      expect(rangesOverlapMinutes(task, gym)).toBe(false);
    }
  });

  it('7. flexible commitment + task → both can be scheduled without overlap', () => {
    const context = ctx({
      recurringAnchors: [anchor('walk', 'Walk', '12:00', '13:00', 'soft')],
      tasks: [{ id: 't1', title: 'Write report', priority: 4, estimatedDuration: 45 }],
    });
    const result = runSchedulerV1(context);
    expect(namedBlocks(result, 'Walk').length).toBeGreaterThan(0);
    expect(taskBlocks(result).length).toBeGreaterThan(0);
    assertNoSolidOverlaps(result);
  });

  it('8. insufficient available time → no overlapping blocks', () => {
    const context = ctx({
      horizonDays: 1,
      googleCalendarEvents: [
        gcal('a', 'A', 10 * 60, 14 * 60),
        gcal('b', 'B', 15 * 60, 20 * 60),
      ],
      tasks: Array.from({ length: 8 }, (_, index) => ({
        id: `t${index}`,
        title: `Task ${index}`,
        priority: 4,
        estimatedDuration: 90,
        deadline: BASE,
      })),
    });
    const result = runSchedulerV1(context, { horizonDays: 1 });
    assertNoSolidOverlaps(result);
    expect(result.unscheduledTasks.length).toBeGreaterThan(0);
  });

  it('9. long task vs fragmented windows follows existing split/unscheduled model', () => {
    const context = ctx({
      googleCalendarEvents: [
        gcal('a', 'A', 11 * 60, 12 * 60),
        gcal('b', 'B', 12 * 60 + 30, 14 * 60),
        gcal('c', 'C', 14 * 60 + 30, 16 * 60),
        gcal('d', 'D', 16 * 60 + 30, 18 * 60),
      ],
      tasks: [{ id: 't1', title: 'Deep work', priority: 5, estimatedDuration: 180, deadline: BASE }],
    });
    const result = runSchedulerV1(context);
    const placed = taskBlocks(result);
    const placedMinutes = placed.reduce((sum, b) => sum + (b.endMinutes - b.startMinutes), 0);
    expect(placedMinutes).toBeLessThanOrEqual(180);
    for (const calendar of calendarBlocks(result)) {
      for (const task of placed) {
        if (task.dateKey !== calendar.dateKey) continue;
        expect(rangesOverlapMinutes(task, calendar)).toBe(false);
      }
    }
    assertNoSolidOverlaps(result);
  });

  it('10. multiple calendar events occupy every listed interval', () => {
    const events = [
      gcal('m1', 'Standup', 11 * 60, 11 * 60 + 30),
      gcal('m2', 'Review', 14 * 60, 15 * 60),
      gcal('m3', '1:1', 17 * 60, 18 * 60),
    ];
    const context = ctx({ googleCalendarEvents: events });
    const result = runSchedulerV1(context);
    const calendars = calendarBlocks(result);
    expect(calendars).toHaveLength(3);
    for (const event of events) {
      expect(calendars.some((block) => (
        block.startMinutes === event.startMinutes && block.endMinutes === event.endMinutes
      ))).toBe(true);
    }
    for (const task of taskBlocks(result)) {
      for (const calendar of calendars) {
        if (task.dateKey !== calendar.dateKey) continue;
        expect(rangesOverlapMinutes(task, calendar)).toBe(false);
      }
    }
  });

  it('11. timetable generation never mutates the calendar event objects', () => {
    const events = [gcal('meet', 'Team meeting', 13 * 60, 14 * 60)];
    const snapshot = structuredClone(events);
    const context = ctx({ googleCalendarEvents: events });
    runSchedule({
      now: new Date(`${BASE}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      tasks: [{ id: 't1', title: 'CS assignment', estimatedDuration: 60 }],
      googleCalendarEvents: events,
      recurringAnchors: [anchor('gym', 'Gym', '13:00', '14:00', 'soft')],
    });
    expect(events).toEqual(snapshot);
  });

  it('12. no-conflict days still schedule tasks', () => {
    const context = ctx({
      tasks: [
        { id: 't1', title: 'Write', priority: 5, estimatedDuration: 45 },
        { id: 't2', title: 'Review', priority: 3, estimatedDuration: 30 },
      ],
    });
    const result = runSchedulerV1(context);
    expect(taskBlocks(result).length).toBeGreaterThan(0);
    assertNoSolidOverlaps(result);
  });

  it('exposes constraint conflicts on the legacy weekly plan', () => {
    const result = runSchedule({
      now: new Date(`${BASE}T10:00:00.000Z`),
      timezone: 'UTC',
      planFromDate: BASE,
      settings: { workingHoursStart: '08:00', workingHoursEnd: '20:00' },
      tasks: [{ id: 't1', title: 'CS assignment', estimatedDuration: 60 }],
      googleCalendarEvents: [gcal('meet', 'Team meeting', 12 * 60, 13 * 60)],
      recurringAnchors: [anchor('gym', 'Gym', '12:00', '13:00', 'hard')],
    });
    const weekly = toLegacyWeeklyPlan(result);
    expect(weekly.warnings.some((w) => /Gym/.test(w.message))).toBe(true);
  });
});
