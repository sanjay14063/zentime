/**
 * Fixed scheduling layer — immovable commitments for a week.
 * Used by the unified weekly planner (Today's Plan + Timetable).
 */

import { endOfWeek } from 'date-fns';
import { generateRecurringOccurrences } from './timetableModels';
import { normalizeAnchor, normalizeTimetableBlock, timeStringToMinutes } from './normalization';
import { toLocalDateKey } from './dayPlanner';

const addDays = (date, days) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

/**
 * Build all fixed (Layer 1) blocks for a week.
 * @returns {{ blocks: Array, rangesByDate: Map<string, Array> }}
 */
export const buildWeekFixedBlocks = ({
  weekStart,
  userBlocks = [],
  recurringAnchors = [],
  oneOffEvents = [],
  googleCalendarEvents = [],
  microsoftCalendarEvents = [],
}) => {
  const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 });
  const fixedBlocks = [];
  const dateByDay = new Map();

  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const date = addDays(weekStart, dayOffset);
    dateByDay.set(date.getDay(), date);
  }

  userBlocks.forEach((block) => {
    const occurrences = generateRecurringOccurrences(block, weekStart);
    occurrences.forEach((occurrence) => {
      fixedBlocks.push(normalizeTimetableBlock({
        ...occurrence,
        name: occurrence.title || occurrence.name,
        taskId: occurrence.linkedTaskId || null,
        startMinutes: occurrence.startMinutes ?? occurrence.startTime,
        endMinutes: occurrence.endMinutes ?? occurrence.endTime,
        type: 'scheduled',
        sourceType: 'commitment',
        layer: 'fixed',
        readOnly: false,
      }));
    });
  });

  recurringAnchors.forEach((anchor) => {
    const days = Array.isArray(anchor.daysOfWeek) ? anchor.daysOfWeek : [];
    const normalized = normalizeAnchor(anchor);
    days.forEach((dayOfWeek) => {
      const startMinutes = normalized.startMinutes;
      const rawEndMinutes = normalized.endMinutes;
      const endMinutes = rawEndMinutes <= startMinutes ? 24 * 60 : rawEndMinutes;

      fixedBlocks.push({
        ...normalizeTimetableBlock({
          id: `anchor-${anchor.id}-${dayOfWeek}`,
          name: anchor.title,
          startMinutes,
          endMinutes,
          day: dayOfWeek,
          priority: 0,
          difficulty: 'low',
          type: 'unscheduled',
        }),
        sourceType: 'commitment',
        layer: 'fixed',
        readOnly: true,
        isImported: true,
      });

      if (rawEndMinutes <= startMinutes) {
        const nextDay = (dayOfWeek + 1) % 7;
        fixedBlocks.push({
          ...normalizeTimetableBlock({
            id: `anchor-${anchor.id}-${nextDay}-overnight`,
            name: anchor.title,
            startMinutes: 0,
            endMinutes: rawEndMinutes,
            day: nextDay,
            priority: 0,
            difficulty: 'low',
            type: 'unscheduled',
          }),
          sourceType: 'commitment',
          layer: 'fixed',
          readOnly: true,
          isImported: true,
        });
      }
    });
  });

  oneOffEvents.forEach((event) => {
    if (!event.start || !event.end) return;
    const eventStart = new Date(event.start);
    if (eventStart < weekStart || eventStart > weekEnd) return;

    const eventEnd = new Date(event.end);
    const endMinutes = eventEnd.getDate() !== eventStart.getDate() && eventEnd > eventStart
      ? 24 * 60
      : (eventEnd.getHours() * 60) + eventEnd.getMinutes();

    fixedBlocks.push({
      ...normalizeTimetableBlock({
        id: `event-${event.id}`,
        name: event.title,
        startMinutes: (eventStart.getHours() * 60) + eventStart.getMinutes(),
        endMinutes,
        day: eventStart.getDay(),
        priority: 0,
        difficulty: 'low',
        type: 'unscheduled',
      }),
      sourceType: 'commitment',
      layer: 'fixed',
      readOnly: true,
      isImported: true,
    });
  });

  googleCalendarEvents.forEach((event) => {
    if (!event.start || !event.end) return;
    const eventStart = new Date(event.start);
    if (eventStart < weekStart || eventStart > weekEnd) return;

    const eventEnd = new Date(event.end);
    const endMinutes = eventEnd.getDate() !== eventStart.getDate() && eventEnd > eventStart
      ? 24 * 60
      : Number(event.endMinutes ?? event.endTime ?? (eventEnd.getHours() * 60) + eventEnd.getMinutes());

    fixedBlocks.push({
      ...normalizeTimetableBlock({
        ...event,
        name: event.title,
        startMinutes: event.startMinutes ?? event.startTime ?? (eventStart.getHours() * 60) + eventStart.getMinutes(),
        endMinutes,
        day: eventStart.getDay(),
        priority: 3,
        difficulty: 'medium',
        type: 'unscheduled',
      }),
      sourceType: 'google_calendar',
      layer: 'fixed',
      readOnly: true,
      isImported: true,
    });
  });

  microsoftCalendarEvents.forEach((event) => {
    if (!event.start || !event.end) return;
    const eventStart = new Date(event.start);
    if (eventStart < weekStart || eventStart > weekEnd) return;

    const eventEnd = new Date(event.end);
    const endMinutes = eventEnd.getDate() !== eventStart.getDate() && eventEnd > eventStart
      ? 24 * 60
      : Number(event.endMinutes ?? event.endTime ?? (eventEnd.getHours() * 60) + eventEnd.getMinutes());

    fixedBlocks.push({
      ...normalizeTimetableBlock({
        ...event,
        name: event.title,
        startMinutes: event.startMinutes ?? event.startTime ?? (eventStart.getHours() * 60) + eventStart.getMinutes(),
        endMinutes,
        day: eventStart.getDay(),
        priority: 3,
        difficulty: 'medium',
        type: 'unscheduled',
      }),
      sourceType: 'microsoft_calendar',
      layer: 'fixed',
      readOnly: true,
      isImported: true,
    });
  });

  const rangesByDate = new Map();
  fixedBlocks.forEach((block) => {
    const date = dateByDay.get(Number(block.day));
    if (!date) return;
    const dateKey = toLocalDateKey(date);
    const start = new Date(date);
    start.setHours(Math.floor(block.startMinutes / 60), block.startMinutes % 60, 0, 0);
    const end = new Date(date);
    if (block.endMinutes >= 24 * 60) {
      end.setDate(end.getDate() + 1);
      end.setHours(0, 0, 0, 0);
    } else {
      end.setHours(Math.floor(block.endMinutes / 60), block.endMinutes % 60, 0, 0);
    }
    if (!rangesByDate.has(dateKey)) rangesByDate.set(dateKey, []);
    rangesByDate.get(dateKey).push({
      id: block.id,
      title: block.name,
      start: start.toISOString(),
      end: end.toISOString(),
      sourceType: block.sourceType,
    });
  });

  return { blocks: fixedBlocks, rangesByDate, dateByDay };
};

/** Day-scoped commitment events (for legacy buildBlockedRanges consumers). */
export const buildDayCommitmentEvents = ({
  targetDate,
  recurringAnchors = [],
  oneOffEvents = [],
  googleCalendarEvents = [],
  microsoftCalendarEvents = [],
}) => {
  const targetKey = toLocalDateKey(targetDate);
  const day = targetDate.getDay();
  const events = [];

  recurringAnchors.forEach((anchor) => {
    if (!Array.isArray(anchor.daysOfWeek)) return;
    const startMinutes = Number(anchor.startMinutes ?? timeStringToMinutes(anchor.startTime));
    const rawEndMinutes = Number(anchor.endMinutes ?? timeStringToMinutes(anchor.endTime));
    const crossesMidnight = rawEndMinutes <= startMinutes;

    if (anchor.daysOfWeek.includes(day)) {
      const endMinutes = crossesMidnight ? 24 * 60 : rawEndMinutes;
      const start = new Date(targetDate);
      start.setHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);
      const end = new Date(targetDate);
      end.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
      events.push({ id: anchor.id, title: anchor.title, start: start.toISOString(), end: end.toISOString(), sourceType: 'commitment' });
    }

    const previousDay = (day + 6) % 7;
    if (crossesMidnight && anchor.daysOfWeek.includes(previousDay)) {
      const start = new Date(targetDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(targetDate);
      end.setHours(Math.floor(rawEndMinutes / 60), rawEndMinutes % 60, 0, 0);
      events.push({ id: `${anchor.id}-overnight`, title: anchor.title, start: start.toISOString(), end: end.toISOString(), sourceType: 'commitment' });
    }
  });

  oneOffEvents.forEach((event) => {
    if (event.start && toLocalDateKey(event.start) === targetKey) {
      events.push({ ...event, sourceType: 'commitment' });
    }
  });

  googleCalendarEvents.forEach((event) => {
    if (event.start && toLocalDateKey(event.start) === targetKey) {
      events.push({ ...event, sourceType: 'google_calendar' });
    }
  });

  microsoftCalendarEvents.forEach((event) => {
    if (event.start && toLocalDateKey(event.start) === targetKey) {
      events.push({ ...event, sourceType: 'microsoft_calendar' });
    }
  });

  return events;
};
