import { describe, expect, it } from 'vitest';
import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { runSchedulerV1 } from './schedulerV1.js';
import { rangesOverlapMinutes } from './utils.js';
import { normalizeMicrosoftCalendarEvent } from '../input/normalizers/normalizeCommitment.js';
import { getConflictResolutionOptions } from '../../services/timetableConflicts.js';
import { toLegacyWeeklyPlan } from '../adapters/timelineAdapter.js';

const BASE = '2026-08-04';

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
    htmlLink: `https://outlook.office.com/calendar/item/${id}`,
    syncedAt: '2026-08-04T10:00:00.000Z',
  };
}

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

describe('Microsoft Calendar scheduling', () => {
  it('normalizes Outlook events as fixed, read-only calendar commitments and preserves the external id', () => {
    const [commitment] = normalizeMicrosoftCalendarEvent(outlook('AAMkA', 'Standup', 10 * 60, 10 * 60 + 30));
    expect(commitment).toMatchObject({
      id: 'AAMkA',
      sourceType: 'microsoft_calendar',
      microsoftEventId: 'AAMkA',
      category: 'calendar',
      isHard: true,
      conflictPolicy: 'fixed',
    });
  });

  it('keeps Outlook events locked and does not drop a overlapping ZenTime commitment', () => {
    const result = runSchedulerV1(ctx({
      microsoftCalendarEvents: [outlook('meet', 'Team standup', 14 * 60, 15 * 60)],
      recurringAnchors: [{
        id: 'gym',
        title: 'Gym',
        startTime: '14:00',
        endTime: '15:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        rigidityLevel: 'hard',
      }],
    }));
    const outlookBlock = named(result, 'Team standup').find((block) => block.dateKey === BASE);
    const gym = named(result, 'Gym').find((block) => block.dateKey === BASE);
    expect(outlookBlock).toMatchObject({
      startMinutes: 14 * 60,
      endMinutes: 15 * 60,
      sourceType: 'microsoft_calendar',
      isLocked: true,
    });
    expect(gym).toMatchObject({ startMinutes: 14 * 60, endMinutes: 15 * 60 });
    expect(result.constraintConflicts.some((conflict) => conflict.requiresUserDecision)).toBe(true);
    expect(result.constraintConflicts[0].provider).toBe('microsoft');
    expect(result.constraintConflicts[0].message).toMatch(/Outlook/i);
  });

  it('records Outlook vs Outlook overlap without deleting either event', () => {
    const result = runSchedulerV1(ctx({
      microsoftCalendarEvents: [
        outlook('a', 'Interview A', 11 * 60, 12 * 60),
        outlook('b', 'Interview B', 11 * 60 + 30, 12 * 60 + 30),
      ],
    }));
    expect(named(result, 'Interview A').some((block) => block.dateKey === BASE)).toBe(true);
    expect(named(result, 'Interview B').some((block) => block.dateKey === BASE)).toBe(true);
    expect(result.constraintConflicts[0].message).toMatch(/cannot change either imported calendar event/i);
  });

  it('records Outlook vs Google overlap without mutating either calendar', () => {
    const result = runSchedulerV1(ctx({
      googleCalendarEvents: [gcal('g1', 'Physics class', 16 * 60, 17 * 60)],
      microsoftCalendarEvents: [outlook('m1', 'Office hours', 16 * 60 + 30, 17 * 60 + 30)],
    }));
    const google = named(result, 'Physics class').find((block) => block.dateKey === BASE);
    const microsoft = named(result, 'Office hours').find((block) => block.dateKey === BASE);
    expect(google.sourceType).toBe('google_calendar');
    expect(microsoft.sourceType).toBe('microsoft_calendar');
    expect(rangesOverlapMinutes(google, microsoft)).toBe(true);
    expect(result.constraintConflicts[0].message).toMatch(/cannot change either imported calendar event/i);
  });

  it('schedules tasks around Outlook events', () => {
    const result = runSchedulerV1(ctx({
      microsoftCalendarEvents: [outlook('class', 'Lecture', 16 * 60, 17 * 60)],
      tasks: [{
        id: 't1',
        title: 'CS assignment',
        priority: 5,
        estimatedDuration: 60,
        deadline: BASE,
      }],
    }));
    const lecture = named(result, 'Lecture').find((block) => block.dateKey === BASE);
    const task = result.timeline.blocks.find((block) => block.taskId === 't1');
    expect(lecture.sourceType).toBe('microsoft_calendar');
    expect(task).toBeTruthy();
    expect(rangesOverlapMinutes(lecture, task)).toBe(false);
  });

  it('preserves provider identity through the legacy week grid', () => {
    const result = runSchedulerV1(ctx({
      microsoftCalendarEvents: [outlook('m1', 'Office hours', 9 * 60, 10 * 60)],
      googleCalendarEvents: [gcal('g1', 'Physics class', 10 * 60, 11 * 60)],
    }));
    const weekly = toLegacyWeeklyPlan(result, { targetDate: BASE });
    const day = weekly.days[BASE];
    const outlookBlock = day.timetable.find((block) => block.name === 'Office hours');
    const googleBlock = day.timetable.find((block) => block.name === 'Physics class');
    expect(outlookBlock.sourceType).toBe('microsoft_calendar');
    expect(outlookBlock.readOnly).toBe(true);
    expect(googleBlock.sourceType).toBe('google_calendar');
    expect(googleBlock.readOnly).toBe(true);
  });

  it('does not offer edit/skip actions for Outlook events in conflict resolution', () => {
    const options = getConflictResolutionOptions({
      kind: 'fixed',
      sourceType: 'microsoft_calendar',
      title: 'Standup',
    });
    expect(options.resolveInOutlookCalendar).toBe(true);
    expect(options.reschedule).toBe(false);
    expect(options.skip).toBe(false);
    expect(options.rigidity).toBe('hard');
  });
});
