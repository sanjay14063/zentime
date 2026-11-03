import { describe, expect, it } from 'vitest';
import {
  normalizeScheduleClock,
  resolveScheduleClock,
  scheduleClockKey,
  SCHEDULE_CLOCK_INTERVAL_MINUTES,
} from './scheduleClock.js';
import { runSchedule } from './runSchedule.js';

const at = (h, m, s = 0) => new Date(2026, 7, 5, h, m, s);
const key = (date) => scheduleClockKey(normalizeScheduleClock(date));

describe('scheduling clock', () => {
  it('uses the engine clock grid as its interval', () => {
    expect(SCHEDULE_CLOCK_INTERVAL_MINUTES).toBe(5);
  });

  it('rounds up to the next interval boundary and ignores seconds', () => {
    expect(key(at(10, 5, 0))).toBe('2026-08-05T10:05');
    expect(key(at(10, 5, 59))).toBe('2026-08-05T10:05');
    expect(key(at(10, 6))).toBe('2026-08-05T10:10');
    expect(key(at(10, 9, 59))).toBe('2026-08-05T10:10');
  });

  it('never rolls past midnight into the next day', () => {
    expect(key(at(23, 56))).toBe('2026-08-05T23:59');
    expect(key(at(23, 59, 59))).toBe('2026-08-05T23:59');
  });

  it('starts the new day at midnight even if the minute tick is still yesterday', () => {
    const staleTick = at(23, 59, 40).getTime();
    expect(scheduleClockKey(resolveScheduleClock({ localDateKey: '2026-08-06', nowMs: staleTick })))
      .toBe('2026-08-06T00:00');
  });

  it('follows the tick when the local date key has not flipped yet', () => {
    const tick = new Date(2026, 7, 6, 0, 0, 20).getTime();
    expect(scheduleClockKey(resolveScheduleClock({ localDateKey: '2026-08-05', nowMs: tick })))
      .toBe('2026-08-06T00:00');
  });

  it('places tasks exactly where planning from the raw minute would', () => {
    const input = (now) => ({
      now,
      weekStart: new Date(2026, 7, 3),
      startTime: '08:00',
      endTime: '20:00',
      tasks: [
        { id: 'a', title: 'A', estimatedDuration: 50, priority: 5 },
        { id: 'b', title: 'B', estimatedDuration: 90, priority: 3 },
      ],
    });
    const blocks = (result) => result.timeline.blocks
      .filter((block) => block.type === 'TASK')
      .map((block) => `${block.taskId}@${block.dateKey} ${block.startMinutes}`);
    for (const raw of [at(10, 6), at(10, 7, 30), at(13, 41)]) {
      expect(blocks(runSchedule(input(normalizeScheduleClock(raw))))).toEqual(blocks(runSchedule(input(raw))));
    }
  });
});
