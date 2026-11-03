import { scheduleClockFromInput, scheduleClockKey } from '../execution/engine/scheduleClock.js';
import { getEffectiveTaskDuration } from '../services/subtasks.js';

/**
 * Task fields the engine never reads. Free text and checklist content only
 * matter through the effective duration, and placement fields are written by
 * placement sync from the engine's own output, so echoing them back must not
 * trigger another run.
 */
const TASK_FIELDS_IGNORED = new Set([
  'description',
  'notes',
  'subtasks',
  'updatedAt',
  'scheduledStart',
  'scheduledEnd',
  'previousScheduledStart',
  'previousScheduledEnd',
  'scheduleChangeReason',
  'scheduleChangedAt',
]);

/** Calendar sync bookkeeping that changes on every sync without changing the event. */
const CALENDAR_FIELDS_IGNORED = new Set(['syncedAt', 'lastSyncedAt', 'updatedAt']);

function canonical(value) {
  if (value == null || typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (Array.isArray(value)) return value.map(canonical);
  const out = {};
  for (const key of Object.keys(value).sort()) out[key] = canonical(value[key]);
  return out;
}

function canonicalJson(value, ignored = null) {
  if (value == null) return '';
  if (typeof value !== 'object') return String(value);
  const source = ignored
    ? Object.fromEntries(Object.entries(value).filter(([key]) => !ignored.has(key)))
    : value;
  try {
    return JSON.stringify(canonical(source));
  } catch {
    return String(value);
  }
}

function sortedCollectionSignature(items, fieldsForItem) {
  return [...(items ?? [])]
    .map((item) => fieldsForItem(item))
    .sort()
    .join('|');
}

function commitmentFields(item) {
  return canonicalJson(item);
}

function calendarEventFields(item) {
  return canonicalJson(item, CALENDAR_FIELDS_IGNORED);
}

function taskFields(item) {
  return `${canonicalJson(item, TASK_FIELDS_IGNORED)}#${getEffectiveTaskDuration(item ?? {}) ?? ''}`;
}

/**
 * Content-aware cache key for the live schedule in `useExecutionSchedule`.
 *
 * Changes when anything the engine reads changes: tasks, projects,
 * commitments, calendar events, settings, energy, or the scheduling clock.
 * The clock is normalised to the engine's planning interval, so the key is
 * stable while time advances inside one interval and changes at midnight.
 * The viewed week is not part of the key; it only selects what is displayed.
 *
 * @param {Record<string, unknown>|null|undefined} input
 * @returns {string}
 */
export function buildScheduleInputSignature(input) {
  if (!input) return '';

  const projects = input.projects;
  const projectSignature = projects instanceof Map
    ? [...projects.entries()]
      .map(([id, project]) => `${id}:${canonicalJson(project)}`)
      .sort()
      .join('|')
    : Array.isArray(projects)
      ? sortedCollectionSignature(projects, (project) => canonicalJson(project))
      : '';

  return [
    sortedCollectionSignature(input.tasks, taskFields),
    projectSignature,
    sortedCollectionSignature(input.recurringAnchors, commitmentFields),
    sortedCollectionSignature(input.oneOffEvents, commitmentFields),
    sortedCollectionSignature(input.googleCalendarEvents, calendarEventFields),
    sortedCollectionSignature(input.microsoftCalendarEvents, calendarEventFields),
    sortedCollectionSignature(input.userBlocks ?? input.timetableBlocks, commitmentFields),
    input.currentEnergy ?? '',
    (input.energyCheckIns ?? []).length,
    (input.pomodoroSessions ?? input.recentSessions ?? []).length,
    canonicalJson(input.peakHours ?? []),
    input.timezone ?? '',
    scheduleClockKey(scheduleClockFromInput(input)),
    canonicalJson(input.settings ?? {}),
  ].join('::');
}
