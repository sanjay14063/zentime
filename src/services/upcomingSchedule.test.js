import { describe, expect, it } from 'vitest';

import {
  getForecastCommitmentsFromTimetable,
  getUpcomingFromTimetable,
} from './upcomingSchedule.js';

describe('upcomingSchedule', () => {
  const now = new Date('2026-08-04T10:00:00');

  const timetable = [
    { id: 'past', name: 'Done task', taskId: 't1', startMinutes: 8 * 60, endMinutes: 9 * 60 },
    { id: 'next', name: 'Write spec', taskId: 't2', startMinutes: 10 * 60 + 30, endMinutes: 12 * 60 },
    { id: 'gym', name: 'Gym', commitmentId: 'c1', startMinutes: 13 * 60, endMinutes: 14 * 60 },
    { id: 'break', name: 'Recovery', type: 'recovery', sourceType: 'recovery', startMinutes: 12 * 60, endMinutes: 12 * 60 + 20 },
    { id: 'sleep', name: 'Sleep', category: 'sleep', startMinutes: 23 * 60, endMinutes: 24 * 60 },
  ];

  it('returns upcoming focus and commitment blocks from today schedule', () => {
    const items = getUpcomingFromTimetable(timetable, { now, limit: 5 });

    expect(items.map((item) => item.title)).toEqual([
      'Write spec',
      'Recovery',
      'Gym',
    ]);
    expect(items[0].kind).toBe('Focus');
    expect(items[2].kind).toBe('Commitment');
  });

  it('excludes past and sleep blocks', () => {
    const items = getUpcomingFromTimetable(timetable, { now, limit: 10 });
    expect(items.some((item) => item.title === 'Done task')).toBe(false);
    expect(items.some((item) => item.title === 'Sleep')).toBe(false);
  });

  it('feeds non-task commitments to zen forecast', () => {
    const commitments = getForecastCommitmentsFromTimetable(timetable, now);
    expect(commitments).toHaveLength(1);
    expect(commitments[0].title).toBe('Gym');
  });
});
