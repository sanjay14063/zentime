import { expandDaysOfWeek, timeStringToMinutes } from './helpers.js';
import { addDaysToDateKey, toLocalDateKey } from '../../utils/dates.js';
import { CONFLICT_POLICY, resolveConflictPolicy } from '../../scheduling/conflictPolicy.js';
import { getAuthoritativeCalendarTimes } from '../../../services/calendarAuthority.js';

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
  const conflictPolicy = resolveConflictPolicy(raw);
  const isProtected = String(raw.type ?? raw.category ?? '').toLowerCase() === 'sleep';

  /** @type {Commitment} */
  const base = {
    id,
    title: String(raw.title ?? raw.name ?? 'Commitment'),
    dateKey,
    startMinutes,
    endMinutes,
    conflictPolicy,
    isHard: isProtected || conflictPolicy === CONFLICT_POLICY.FIXED,
    category: raw.category ? String(raw.category) : raw.type ? String(raw.type) : undefined,
    recurrence: raw.recurrence ? String(raw.recurrence) : undefined,
    description: raw.description ? String(raw.description) : undefined,
    color: raw.color ? String(raw.color) : undefined,
  };

  return toCommitmentSegments(base, splitAcrossMidnight(dateKey, startMinutes, endMinutes));
}

/**
 * One-off events are stored as ISO `start` / `end` instants. Derive local
 * clock minutes from them when no explicit minutes or clock times exist; an end
 * on a later day becomes minutes past midnight so it splits per day.
 *
 * @param {Record<string, unknown>} event
 * @param {string} dateKey Local date of `start`
 */
export function withOneOffClockMinutes(event, dateKey) {
  if (event.startMinutes != null || event.startTime != null) return event;
  const start = new Date(String(event.start));
  const end = new Date(String(event.end ?? ''));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return event;
  const [y, m, d] = dateKey.split('-').map(Number);
  const startOfDay = new Date(y, m - 1, d);
  const endDayOffset = Math.round(
    (new Date(end.getFullYear(), end.getMonth(), end.getDate()) - startOfDay) / (MINUTES_PER_DAY * 60_000),
  );
  return {
    ...event,
    startMinutes: (start.getHours() * 60) + start.getMinutes(),
    endMinutes: (endDayOffset * MINUTES_PER_DAY) + (end.getHours() * 60) + end.getMinutes(),
  };
}

/**
 * @param {Record<string, unknown>} event
 * @returns {Commitment[]}
 */
export function normalizeGoogleCalendarEvent(event) {
  return normalizeExternalCalendarEvent(event, 'google_calendar', '#34a853');
}

/**
 * @param {Record<string, unknown>} event
 * @returns {Commitment[]}
 */
export function normalizeMicrosoftCalendarEvent(event) {
  return normalizeExternalCalendarEvent(event, 'microsoft_calendar', '#0078d4');
}

/**
 * @param {Record<string, unknown>} event
 * @param {'google_calendar'|'microsoft_calendar'} sourceType
 * @param {string} defaultColor
 * @returns {Commitment[]}
 */
function normalizeExternalCalendarEvent(event, sourceType, defaultColor) {
  const authoritative = getAuthoritativeCalendarTimes(event);
  if (!authoritative.start || !authoritative.end) return [];

  const start = new Date(String(authoritative.start));
  const end = new Date(String(authoritative.end));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  const dateKey = authoritative.eventDate
    ? String(authoritative.eventDate)
    : toLocalDateKey(start);

  const startMinutes = Number.isFinite(Number(authoritative.startMinutes))
    ? Number(authoritative.startMinutes)
    : (start.getHours() * 60) + start.getMinutes();

  const rawEndMinutes = Number.isFinite(Number(authoritative.endMinutes))
    ? Number(authoritative.endMinutes)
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

  const externalId = String(event.externalEventId ?? event.microsoftEventId ?? event.googleEventId ?? event.id ?? '');

  /** @type {Commitment} */
  const base = {
    id: externalId || `${sourceType}-${dateKey}-${startMinutes}`,
    title: String(event.title ?? event.summary ?? event.subject ?? 'Calendar event'),
    dateKey,
    startMinutes,
    endMinutes,
    isHard: true,
    conflictPolicy: CONFLICT_POLICY.FIXED,
    sourceType,
    calendarId: event.calendarId ? String(event.calendarId) : undefined,
    googleEventId: sourceType === 'google_calendar' ? externalId : undefined,
    microsoftEventId: sourceType === 'microsoft_calendar' ? externalId : undefined,
    htmlLink: event.htmlLink ? String(event.htmlLink) : undefined,
    syncedAt: event.syncedAt ? String(event.syncedAt) : undefined,
    category: 'calendar',
    description: event.description ? String(event.description) : undefined,
    color: event.color ? String(event.color) : defaultColor,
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
 * @param {unknown[]} [sources.microsoftCalendarEvents]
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

  for (const raw of sources.microsoftCalendarEvents ?? []) {
    push(normalizeMicrosoftCalendarEvent(/** @type {Record<string, unknown>} */ (raw)));
  }

  for (const raw of sources.oneOffEvents ?? []) {
    const event = /** @type {Record<string, unknown>} */ (raw);
    if (!event.start) continue;
    const dateKey = toLocalDateKey(event.start);
    push(normalizeCommitmentOccurrence(withOneOffClockMinutes(event, dateKey), dateKey));
  }

  for (const raw of sources.recurringAnchors ?? []) {
    const anchor = /** @type {Record<string, unknown>} */ (raw);
    const days = Array.isArray(anchor.daysOfWeek) ? anchor.daysOfWeek.map(Number) : [];
    const skippedDates = Array.isArray(anchor.skippedDates) ? anchor.skippedDates : [];
    const overrides = /** @type {Record<string, Record<string, unknown>>} */ (
      anchor.occurrenceOverrides ?? {}
    );

    for (const dateKey of expandDaysOfWeek(days, lookbackFrom, horizonDays + 1)) {
      if (skippedDates.includes(dateKey)) continue;
      const override = overrides[dateKey];
      push(normalizeCommitmentOccurrence(
        override ? { ...anchor, ...override } : anchor,
        dateKey,
      ));
    }
  }

  for (const raw of sources.timetableBlocks ?? []) {
    const block = /** @type {Record<string, unknown>} */ (raw);
    const explicitDateKey = block.dateKey ?? block.eventDate;
    const skippedDates = Array.isArray(block.skippedOccurrences)
      ? block.skippedOccurrences
      : [];
    const overrides = /** @type {Record<string, Record<string, unknown>>} */ (
      block.occurrenceOverrides ?? {}
    );

    if (explicitDateKey) {
      if (!skippedDates.includes(String(explicitDateKey))) {
        const override = overrides[String(explicitDateKey)];
        push(normalizeCommitmentOccurrence(
          override ? { ...block, ...override } : block,
          String(explicitDateKey),
        ));
      }
      continue;
    }

    for (const dateKey of expandDaysOfWeek(
      timetableBlockDaysOfWeek(block),
      lookbackFrom,
      horizonDays + 1
    )) {
      if (skippedDates.includes(dateKey)) continue;
      const override = overrides[dateKey];
      push(normalizeCommitmentOccurrence(
        override ? { ...block, ...override } : block,
        dateKey,
      ));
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
