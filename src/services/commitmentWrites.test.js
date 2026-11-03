import { describe, expect, it } from 'vitest';
import {
  buildOneOffEventUpdate,
  buildRecurringAnchorUpdate,
  createOneOffEvent,
  createRecurringAnchor,
} from './dataModels.js';
import { buildTimetableBlockUpdate } from './timetableModels.js';
import { buildScheduleInputSignature } from '../hooks/scheduleInputSignature.js';
import { normalizeAllCommitments } from '../execution/input/normalizers/normalizeCommitment.js';

const CREATED = '2026-07-01T09:00:00.000Z';
const EDITED_AT = new Date('2026-08-05T10:07:00.000Z');

const weeklyRule = { type: 'weekly', daysOfWeek: [1, 3] };

describe('timetable block updates', () => {
  it('keeps a recurring block recurring when it is moved', () => {
    const update = buildTimetableBlockUpdate({ startMinutes: 600, endMinutes: 660, day: 3 }, EDITED_AT);
    expect(update).not.toHaveProperty('isRecurring');
    expect(update).not.toHaveProperty('recurrenceRule');
    expect(update.startMinutes).toBe(600);
  });

  it('keeps a recurring block recurring when it is resized', () => {
    expect(buildTimetableBlockUpdate({ endMinutes: 720 }, EDITED_AT)).not.toHaveProperty('isRecurring');
  });

  it('derives isRecurring when the update sets a recurrence rule', () => {
    expect(buildTimetableBlockUpdate({ recurrenceRule: weeklyRule }, EDITED_AT).isRecurring).toBe(true);
  });

  it('clears isRecurring when the update explicitly removes the rule', () => {
    const update = buildTimetableBlockUpdate({ recurrenceRule: null }, EDITED_AT);
    expect(update.isRecurring).toBe(false);
    expect(update.recurrenceRule).toBeNull();
  });

  it('never rewrites createdAt or identity, and stamps updatedAt', () => {
    const update = buildTimetableBlockUpdate({
      id: 'block-1',
      userId: 'someone-else',
      createdAt: '2026-08-05T10:00:00.000Z',
      title: 'Lab',
    }, EDITED_AT);
    expect(update).toEqual({ title: 'Lab', updatedAt: EDITED_AT.toISOString() });
  });
});

describe('recurring anchor edits', () => {
  const stored = { id: 'gym', ...createRecurringAnchor({
    title: 'Gym',
    type: 'sports',
    startTime: '18:00',
    endTime: '19:00',
    daysOfWeek: [1, 3, 5],
    rigidityLevel: 'hard',
  }, 'user-1'), createdAt: CREATED, updatedAt: CREATED };

  const update = buildRecurringAnchorUpdate({
    title: 'Gym',
    type: 'sports',
    startTime: '19:00',
    endTime: '20:30',
    daysOfWeek: [2, 4],
    rigidityLevel: 'hard',
  }, EDITED_AT);

  it('does not include createdAt or userId, so the stored values survive', () => {
    expect(update).not.toHaveProperty('createdAt');
    expect(update).not.toHaveProperty('userId');
    const merged = { ...stored, ...update };
    expect(merged.createdAt).toBe(CREATED);
    expect(merged.userId).toBe('user-1');
  });

  it('stamps updatedAt with the edit time and derives minutes', () => {
    expect(update.updatedAt).toBe(EDITED_AT.toISOString());
    expect(update.startMinutes).toBe(19 * 60);
    expect(update.endMinutes).toBe(20 * 60 + 30);
    expect(update.durationMinutes).toBe(90);
  });

  it('keeps recurrence, skipped dates and overrides stored on the anchor', () => {
    const withHistory = { ...stored, skippedDates: ['2026-08-03'], occurrenceOverrides: { '2026-08-05': { startMinutes: 1200, endMinutes: 1260 } } };
    const merged = { ...withHistory, ...update };
    expect(merged.daysOfWeek).toEqual([2, 4]);
    expect(merged.skippedDates).toEqual(['2026-08-03']);
    expect(merged.occurrenceOverrides).toEqual(withHistory.occurrenceOverrides);
  });

  it('changes the schedule signature so the timetable recalculates', () => {
    const base = { tasks: [], targetDate: new Date(2026, 7, 5, 10, 7) };
    expect(buildScheduleInputSignature({ ...base, recurringAnchors: [{ ...stored, ...update }] }))
      .not.toBe(buildScheduleInputSignature({ ...base, recurringAnchors: [stored] }));
  });

  it('stamps both createdAt and updatedAt on create', () => {
    expect(stored.userId).toBe('user-1');
    const fresh = createRecurringAnchor({ title: 'Read', startTime: '07:00', endTime: '07:30' }, 'user-1');
    expect(typeof fresh.createdAt).toBe('string');
    expect(fresh.updatedAt).toBe(fresh.createdAt);
  });
});

describe('one-off event edits', () => {
  const stored = {
    id: 'exam',
    ...createOneOffEvent({
      title: 'Exam',
      start: new Date(2026, 7, 20, 14, 0).toISOString(),
      end: new Date(2026, 7, 20, 15, 30).toISOString(),
      type: 'exam',
    }, 'user-1'),
    createdAt: CREATED,
  };

  it('keeps createdAt and stamps updatedAt', () => {
    const update = buildOneOffEventUpdate({
      title: 'Exam (room 4)',
      start: stored.start,
      end: stored.end,
      type: 'exam',
    }, EDITED_AT);
    expect(update).not.toHaveProperty('createdAt');
    expect({ ...stored, ...update }.createdAt).toBe(CREATED);
    expect(update.updatedAt).toBe(EDITED_AT.toISOString());
  });

  it('is placed on its local date at its local clock time', () => {
    const [commitment] = normalizeAllCommitments({ oneOffEvents: [stored] }, '2026-08-17', 7);
    expect(commitment).toMatchObject({ dateKey: '2026-08-20', startMinutes: 14 * 60, endMinutes: 15 * 60 + 30 });
  });

  it('splits an event that ends on a later day', () => {
    const overnight = {
      ...stored,
      start: new Date(2026, 7, 20, 22, 0).toISOString(),
      end: new Date(2026, 7, 21, 2, 0).toISOString(),
    };
    const segments = normalizeAllCommitments({ oneOffEvents: [overnight] }, '2026-08-17', 7)
      .map((c) => `${c.dateKey} ${c.startMinutes}-${c.endMinutes}`);
    expect(segments).toEqual(['2026-08-20 1320-1440', '2026-08-21 0-120']);
  });

  it('respects explicit clock minutes when present', () => {
    const [commitment] = normalizeAllCommitments({
      oneOffEvents: [{ ...stored, startMinutes: 9 * 60, endMinutes: 10 * 60 }],
    }, '2026-08-17', 7);
    expect(commitment.startMinutes).toBe(9 * 60);
  });
});
