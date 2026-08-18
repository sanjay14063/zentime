import { expandDaysOfWeek, timeStringToMinutes } from './helpers.js';
import { addDaysToDateKey, toLocalDateKey } from '../../utils/dates.js';

/**
 * @typedef {import('../../models/Commitment.ts').Commitment} Commitment
 */

const MINUTES_PER_DAY = 1440;

/**
 * Split an absolute minute range into one segment per calendar day.
 *
 * A commitment crossing midnight becomes `start → 24:00` on its first day plus
 * `00:00 → end` on the next, which keeps every downstream consumer working in
 * plain single-day minute ranges. Works for any commitment, with no special
 * casing for sleep or any other category.
 *
 * @param {string} dateKey Day the commitment starts on
 * @param {number} startMinutes Minutes from midnight on `dateKey`
 * @param {number} endMinutes Minutes from the same midnight (may exceed 1440)
 * @returns {Array<{ dateKey: string, startMinutes: number, endMinutes: number }>}
 */
export function splitAcrossMidnight(dateKey, startMinutes, endMinutes) {
  /** @type {Array<{ dateKey: string, startMinutes: number, endMinutes: number }>} */
  const segments = [];
  let cursor = startMinutes;
  let dayOffset = 0;

  while (cursor < endMinutes && dayOffset < 32) {
    const dayEnd = (dayOffset + 1) * MINUTES_PER_DAY;
    const segmentEnd = Math.min(endMinutes, dayEnd);

    segments.push({
      dateKey: addDaysToDateKey(dateKey, dayOffset),
      startMinutes: cursor - (dayOffset * MINUTES_PER_DAY),
      endMinutes: segmentEnd - (dayOffset * MINUTES_PER_DAY),
    });

    cursor = segmentEnd;
    dayOffset += 1;
  }

  return segments;
}

/**
 * @param {Commitment} base
 * @param {Array<{ dateKey: string, startMinutes: number, endMinutes: number }>} segments
 * @returns {Commitment[]}
 */
function toCommitmentSegments(base, segments) {
  if (segments.length <= 1) {
    return segments.map((segment) => ({ ...base, ...segment }));
  }

  return segments.map((segment, index) => ({
    ...base,
    ...segment,
    id: `${base.id}--d${index}`,
    overnightGroupId: base.id,
    segmentIndex: index,
    segmentTotal: segments.length,
    continuesNextDay: index < segments.length - 1,
    continuedFromPreviousDay: index > 0,
  }));
}

/**
 * Normalize one commitment occurrence into per-day segments.
 *
 * An end time at or before the start time is read as crossing midnight
 * (e.g. `23:00 → 08:00` becomes a nine-hour overnight commitment).
 *
 * @param {Record<string, unknown>} raw
 * @param {string} dateKey
 * @returns {Commitment[]}
 */
export function normalizeCommitmentOccurrence(raw, dateKey) {
  const startMinutes = Number(
    raw.startMinutes ??
    timeStringToMinutes(String(raw.startTime ?? '00:00'))
  );
  let endMinutes = Number(
    raw.endMinutes ??
    timeStringToMinutes(String(raw.endTime ?? '00:00'))
  );

  if (!Number.isFinite(startMinutes) || !Number.isFinite(endMinutes)) return [];

  if (endMinutes < startMinutes) {
    endMinutes += MINUTES_PER_DAY;
  }
  if (endMinutes === startMinutes) return [];

  const id = String(raw.id ?? `${raw.title}-${dateKey}-${startMinutes}`);
  const rigidity = raw.rigidityLevel ?? raw.isHard;

  /** @type {Commitment} */
  const base = {
    id,
    title: String(raw.title ?? raw.name ?? 'Commitment'),
    dateKey,
    startMinutes,
    endMinutes,
    isHard: rigidity === 'hard' || rigidity === true || raw.sourceType === 'google_calendar',
    category: raw.category ? String(raw.category) : raw.type ? String(raw.type) : undefined,
    recurrence: raw.recurrence ? String(raw.recurrence) : undefined,
    description: raw.description ? String(raw.description) : undefined,
    color: raw.color ? String(raw.color) : undefined,
  };

  return toCommitmentSegments(base, splitAcrossMidnight(dateKey, startMinutes, endMinutes));
}

/**
 * @param {Record<string, unknown>} event
 * @returns {Commitment[]}
 */
export function normalizeGoogleCalendarEvent(event) {
  if (!event.start || !event.end) return [];

  const start = new Date(String(event.start));
  const end = new Date(String(event.end));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  const dateKey = event.eventDate
    ? String(event.eventDate)
    : toLocalDateKey(start);

  const startMinutes = Number.isFinite(Number(event.startMinutes))
    ? Number(event.startMinutes)
    : (start.getHours() * 60) + start.getMinutes();

  const rawEndMinutes = Number.isFinite(Number(event.endMinutes))
    ? Number(event.endMinutes)
    : (end.getHours() * 60) + end.getMinutes();

  // Prefer the real timestamp span so multi-day events keep their full length;
  // fall back to a single midnight wrap when only minute fields are available.
  const spanMinutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  const endMinutes = spanMinutes > 0
    ? startMinutes + spanMinutes
    : rawEndMinutes <= startMinutes
      ? rawEndMinutes + MINUTES_PER_DAY
      : rawEndMinutes;

  if (endMinutes <= startMinutes) return [];

  /** @type {Commitment} */
  const base = {
    id: String(event.externalEventId ?? event.id ?? `gcal-${dateKey}-${startMinutes}`),
    title: String(event.title ?? event.summary ?? 'Calendar event'),
    dateKey,
    startMinutes,
    endMinutes,
    isHard: true,
    category: 'calendar',
    description: event.description ? String(event.description) : undefined,
    color: event.color ? String(event.color) : '#34a853',
  };

  return toCommitmentSegments(base, splitAcrossMidnight(dateKey, startMinutes, endMinutes));
}

/**
 * Days of week a timetable block occupies when it carries no explicit date.
 *
 * @param {Record<string, unknown>} block
 * @returns {number[]}
 */
function timetableBlockDaysOfWeek(block) {
  const rule = /** @type {Record<string, unknown>|null} */ (block.recurrenceRule ?? null);

  if (rule?.type === 'daily') return [0, 1, 2, 3, 4, 5, 6];
  if (Array.isArray(rule?.daysOfWeek)) return rule.daysOfWeek.map(Number);
  if (Array.isArray(block.daysOfWeek)) return block.daysOfWeek.map(Number);
  if (Number.isFinite(Number(block.day))) return [Number(block.day)];

  return [];
}

/**
 * Gather all commitment sources into flat Commitment[] for the planning horizon.
 *
 * Recurring sources are expanded from one day before `planFromDate` so that a
 * commitment starting the previous evening still blocks the morning of the
 * first planned day.
 *
 * @param {Object} sources
 * @param {unknown[]} [sources.recurringAnchors]
 * @param {unknown[]} [sources.oneOffEvents]
 * @param {unknown[]} [sources.timetableBlocks]
 * @param {unknown[]} [sources.googleCalendarEvents]
 * @param {unknown[]} [sources.commitments]
 * @param {string} planFromDate
 * @param {number} horizonDays
 * @returns {Commitment[]}
 */
export function normalizeAllCommitments(sources, planFromDate, horizonDays = 7) {
  /** @type {Commitment[]} */
  const result = [];
  const seen = new Set();

  const lookbackFrom = addDaysToDateKey(planFromDate, -1);
  const horizonEnd = addDaysToDateKey(planFromDate, horizonDays);

  const push = (commitments) => {
    for (const commitment of commitments ?? []) {
      if (!commitment) continue;
      if (commitment.dateKey < planFromDate || commitment.dateKey >= horizonEnd) continue;
      const key = `${commitment.id}:${commitment.dateKey}:${commitment.startMinutes}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(commitment);
    }
  };

  for (const raw of sources.googleCalendarEvents ?? []) {
    push(normalizeGoogleCalendarEvent(/** @type {Record<string, unknown>} */ (raw)));
  }

  for (const raw of sources.oneOffEvents ?? []) {
    const event = /** @type {Record<string, unknown>} */ (raw);
    if (!event.start) continue;
    const dateKey = toLocalDateKey(event.start);
    push(normalizeCommitmentOccurrence(event, dateKey));
  }

  for (const raw of sources.recurringAnchors ?? []) {
    const anchor = /** @type {Record<string, unknown>} */ (raw);
    const days = Array.isArray(anchor.daysOfWeek) ? anchor.daysOfWeek.map(Number) : [];
    for (const dateKey of expandDaysOfWeek(days, lookbackFrom, horizonDays + 1)) {
      push(normalizeCommitmentOccurrence(anchor, dateKey));
    }
  }

  for (const raw of sources.timetableBlocks ?? []) {
    const block = /** @type {Record<string, unknown>} */ (raw);
    const explicitDateKey = block.dateKey ?? block.eventDate;

    if (explicitDateKey) {
      push(normalizeCommitmentOccurrence(block, String(explicitDateKey)));
      continue;
    }

    for (const dateKey of expandDaysOfWeek(
      timetableBlockDaysOfWeek(block),
      lookbackFrom,
      horizonDays + 1
    )) {
      push(normalizeCommitmentOccurrence(block, dateKey));
    }
  }

  for (const raw of sources.commitments ?? []) {
    const item = /** @type {Record<string, unknown>} */ (raw);
    if (item.dateKey) {
      push(normalizeCommitmentOccurrence(item, String(item.dateKey)));
    }
  }

  return result.sort((a, b) => {
    const dateDiff = a.dateKey.localeCompare(b.dateKey);
    if (dateDiff !== 0) return dateDiff;
    return a.startMinutes - b.startMinutes;
  });
}
