import { describe, it, expect } from 'vitest';
import {
  splitAcrossMidnight,
  normalizeCommitmentOccurrence,
  normalizeGoogleCalendarEvent,
  normalizeAllCommitments,
} from './normalizeCommitment.js';
import { runSchedule } from '../../engine/runSchedule.js';
import { toLegacyWeeklyPlan } from '../../adapters/timelineAdapter.js';
import { carveFreeWindows } from '../../scheduling/utils.js';
import { overnightCommitmentInput, BASE } from '../../__fixtures__/scheduleInputs.js';

const NEXT = '2026-08-05';

describe('splitAcrossMidnight', () => {
  it('leaves a same-day range untouched', () => {
    expect(splitAcrossMidnight(BASE, 540, 600)).toEqual([
      { dateKey: BASE, startMinutes: 540, endMinutes: 600 },
    ]);
  });

  it('splits a midnight-crossing range at the day boundary', () => {
    expect(splitAcrossMidnight(BASE, 1380, 1920)).toEqual([
      { dateKey: BASE, startMinutes: 1380, endMinutes: 1440 },
      { dateKey: NEXT, startMinutes: 0, endMinutes: 480 },
    ]);
  });

  it('splits a multi-day range into one segment per day', () => {
    const segments = splitAcrossMidnight(BASE, 600, 600 + (2 * 1440));
    expect(segments).toHaveLength(3);
    expect(segments.map((s) => s.dateKey)).toEqual([BASE, NEXT, '2026-08-06']);
    expect(segments[1]).toEqual({ dateKey: NEXT, startMinutes: 0, endMinutes: 1440 });
  });
});

describe('normalizeCommitmentOccurrence', () => {
  it('reads an end time before the start time as crossing midnight', () => {
    const segments = normalizeCommitmentOccurrence(
      { id: 'sleep', title: 'Sleep', startTime: '23:00', endTime: '08:00' },
      BASE
    );

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({
      dateKey: BASE,
      startMinutes: 1380,
      endMinutes: 1440,
      overnightGroupId: 'sleep',
      segmentIndex: 0,
      segmentTotal: 2,
      continuesNextDay: true,
      continuedFromPreviousDay: false,
    });
    expect(segments[1]).toMatchObject({
      dateKey: NEXT,
      startMinutes: 0,
      endMinutes: 480,
      overnightGroupId: 'sleep',
      segmentIndex: 1,
      continuesNextDay: false,
      continuedFromPreviousDay: true,
    });
  });

  it('gives each segment a distinct id so blocks never collide', () => {
    const segments = normalizeCommitmentOccurrence(
      { id: 'sleep', title: 'Sleep', startTime: '23:00', endTime: '08:00' },
      BASE
    );
    expect(new Set(segments.map((s) => s.id)).size).toBe(2);
  });

  it('splits 22:30 → 07:30 overnight sleep', () => {
    const segments = normalizeCommitmentOccurrence(
      { id: 'sleep', title: 'Sleep', startTime: '22:30', endTime: '07:30' },
      BASE,
    );

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ dateKey: BASE, startMinutes: 1350, endMinutes: 1440 });
    expect(segments[1]).toMatchObject({ dateKey: NEXT, startMinutes: 0, endMinutes: 450 });
  });

  it('splits midnight → 08:00 sleep on the same calendar day start', () => {
    const segments = normalizeCommitmentOccurrence(
      { id: 'sleep', title: 'Sleep', startTime: '00:00', endTime: '08:00' },
      BASE,
    );

    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ dateKey: BASE, startMinutes: 0, endMinutes: 480 });
  });

  it('handles sleep crossing a week boundary', () => {
    const saturday = '2026-08-08';
    const sunday = '2026-08-09';
    const segments = normalizeCommitmentOccurrence(
      { id: 'sleep', title: 'Sleep', startTime: '23:00', endTime: '08:00' },
      saturday,
    );

    expect(segments[0].dateKey).toBe(saturday);
    expect(segments[1].dateKey).toBe(sunday);
  });

  it('handles sleep crossing month/year boundaries when dates advance', () => {
    const dec31 = '2026-12-31';
    const jan1 = '2027-01-01';
    const segments = normalizeCommitmentOccurrence(
      { id: 'sleep', title: 'Sleep', startTime: '23:00', endTime: '08:00' },
      dec31,
    );

    expect(segments).toHaveLength(2);
    expect(segments[0].dateKey).toBe(dec31);
    expect(segments[1].dateKey).toBe(jan1);
  });

  it('carries no overnight metadata for same-day commitments', () => {
    const [segment] = normalizeCommitmentOccurrence(
      { id: 'gym', title: 'Gym', startTime: '18:00', endTime: '19:00' },
      BASE
    );
    expect(segment.id).toBe('gym');
    expect(segment.overnightGroupId).toBeUndefined();
    expect(segment.continuesNextDay).toBeUndefined();
  });

  it('drops zero-length commitments', () => {
    expect(normalizeCommitmentOccurrence(
      { id: 'x', title: 'X', startTime: '09:00', endTime: '09:00' },
      BASE
    )).toEqual([]);
  });
});

describe('normalizeGoogleCalendarEvent', () => {
  it('splits an overnight calendar event', () => {
    const segments = normalizeGoogleCalendarEvent({
      id: 'redeye',
      title: 'Red-eye flight',
      start: `${BASE}T22:00:00.000Z`,
      end: `${NEXT}T06:00:00.000Z`,
      eventDate: BASE,
      startMinutes: 1320,
      endMinutes: 360,
    });

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ dateKey: BASE, startMinutes: 1320, endMinutes: 1440 });
    expect(segments[1]).toMatchObject({ dateKey: NEXT, startMinutes: 0, endMinutes: 360 });
  });
});

describe('normalizeAllCommitments with a recurring overnight anchor', () => {
  const sleep = {
    id: 'sleep',
    title: 'Sleep',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    startTime: '23:00',
    endTime: '08:00',
    rigidityLevel: 'hard',
  };

  it('blocks the first planned morning from the previous evening', () => {
    const commitments = normalizeAllCommitments({ recurringAnchors: [sleep] }, BASE, 3);
    const firstDay = commitments.filter((c) => c.dateKey === BASE);

    expect(firstDay).toHaveLength(2);
    expect(firstDay[0]).toMatchObject({
      startMinutes: 0,
      endMinutes: 480,
      continuedFromPreviousDay: true,
    });
    expect(firstDay[1]).toMatchObject({ startMinutes: 1380, endMinutes: 1440 });
  });

  it('keeps every segment inside the requested horizon', () => {
    const commitments = normalizeAllCommitments({ recurringAnchors: [sleep] }, BASE, 3);
    const dateKeys = [...new Set(commitments.map((c) => c.dateKey))];

    expect(dateKeys).toEqual([BASE, NEXT, '2026-08-06']);
  });

  it('never emits a segment spilling past midnight', () => {
    const commitments = normalizeAllCommitments({ recurringAnchors: [sleep] }, BASE, 7);
    for (const commitment of commitments) {
      expect(commitment.startMinutes).toBeGreaterThanOrEqual(0);
      expect(commitment.endMinutes).toBeLessThanOrEqual(1440);
      expect(commitment.endMinutes).toBeGreaterThan(commitment.startMinutes);
    }
  });
});

describe('scheduling around an overnight commitment', () => {
  const result = runSchedule(overnightCommitmentInput());

  const commitmentBlocks = result.timeline.blocks.filter((b) => b.type === 'COMMITMENT');
  const taskBlocks = result.timeline.blocks.filter((b) => b.type === 'TASK');

  it('places the overnight commitment on both sides of midnight', () => {
    const onBase = commitmentBlocks.filter((b) => b.dateKey === BASE);
    expect(onBase.map((b) => [b.startMinutes, b.endMinutes])).toEqual(
      expect.arrayContaining([[0, 480], [1380, 1440]])
    );
  });

  it('never places a task inside a commitment', () => {
    expect(taskBlocks.length).toBeGreaterThan(0);

    for (const task of taskBlocks) {
      for (const commitment of commitmentBlocks) {
        if (commitment.dateKey !== task.dateKey) continue;
        const overlaps = task.startMinutes < commitment.endMinutes
          && commitment.startMinutes < task.endMinutes;
        expect(overlaps, `${task.taskId} overlaps ${commitment.title}`).toBe(false);
      }
    }
  });

  it('starts no task before the overnight commitment ends', () => {
    for (const task of taskBlocks) {
      expect(task.startMinutes).toBeGreaterThanOrEqual(480);
    }
  });

  it('carves free windows that begin after the commitment, not at day start', () => {
    const { workingHours } = result.context.constraints;
    const windows = carveFreeWindows(
      BASE,
      commitmentBlocks,
      workingHours.startMinutes,
      workingHours.endMinutes
    );

    expect(windows.length).toBeGreaterThan(0);
    for (const window of windows) {
      expect(window.startMinutes).toBeGreaterThanOrEqual(480);
      expect(window.endMinutes).toBeLessThanOrEqual(1380);
    }
  });

  it('renders both segments in the legacy timetable, marking the continuation', () => {
    const legacy = toLegacyWeeklyPlan(result);
    const blocks = legacy.days[BASE].timetable
      .filter((b) => /Sleep/.test(String(b.name ?? b.title)));

    expect(blocks.length).toBeGreaterThanOrEqual(2);

    const continued = blocks.find((b) => b.continuedFromPreviousDay);
    expect(continued).toBeTruthy();
    expect(String(continued.name ?? continued.title)).toMatch(/\(cont\.\)/);
    expect(continued.startMinutes).toBe(0);

    for (const block of blocks) {
      expect(block.endMinutes).toBeLessThanOrEqual(1440);
    }
  });
});
