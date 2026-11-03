/**
 * Task list scope helpers — due-today, deleted, local calendar dates.
 */

import { TASK_STATUS } from './normalization';

export function localDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDeadlineDate(raw) {
  if (raw == null || raw === '') return null;
  const value = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T12:00:00`);
  }
  const date = new Date(value.includes('T') ? value : `${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

export function taskDeadlineInstant(task = {}) {
  return parseDeadlineDate(task.deadline || task.hardDeadline || task.softDeadline);
}

export function isTaskDeleted(task = {}) {
  return task.deleted === true;
}

export function isTaskDueOnLocalDay(task, dayKey = localDateKey()) {
  const date = taskDeadlineInstant(task);
  if (!date) return false;
  return localDateKey(date) === dayKey;
}

export function isTaskDueToday(task, now = new Date()) {
  return isTaskDueOnLocalDay(task, localDateKey(now));
}

export function isTaskCompleted(task = {}) {
  return Boolean(task.completed) || task.status === TASK_STATUS.COMPLETED;
}

export function taskCompletedInstant(task = {}) {
  const raw = task.completedAt || task.completed_at || null;
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function dateFromDayKey(dayKey) {
  const [year, month, day] = String(dayKey || '').split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1, 12, 0, 0);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function formatCompletedDayDetail(date, now, { includeYear = false } = {}) {
  if (!date) return null;
  const sameYear = !includeYear && date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function formatCompletedDayParts(dayKey, now = new Date()) {
  if (!dayKey) return { label: 'Earlier', detail: null };
  const date = dateFromDayKey(dayKey);
  if (!date) return { label: 'Earlier', detail: null };

  const todayKey = localDateKey(now);
  if (dayKey === todayKey) {
    return { label: 'Today', detail: formatCompletedDayDetail(date, now) };
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (dayKey === localDateKey(yesterday)) {
    return { label: 'Yesterday', detail: formatCompletedDayDetail(date, now) };
  }

  return {
    label: date.toLocaleDateString(undefined, { weekday: 'long' }),
    detail: formatCompletedDayDetail(date, now, {
      includeYear: date.getFullYear() !== now.getFullYear(),
    }),
  };
}

export function formatCompletedDayHeading(dayKey, now = new Date()) {
  const { label, detail } = formatCompletedDayParts(dayKey, now);
  return detail ? `${label} · ${detail}` : label;
}

export function groupTasksByCompletedDay(tasks = [], now = new Date()) {
  const buckets = new Map();
  (tasks || []).forEach((task) => {
    const instant = taskCompletedInstant(task);
    const key = instant ? localDateKey(instant) : '';
    const list = buckets.get(key);
    if (list) list.push(task);
    else buckets.set(key, [task]);
  });

  return [...buckets.keys()]
    .sort((a, b) => {
      if (!a) return 1;
      if (!b) return -1;
      return b.localeCompare(a);
    })
    .map((key) => {
      const parts = formatCompletedDayParts(key, now);
      return {
      key: key || 'unknown',
      label: parts.label,
      detail: parts.detail,
      tasks: buckets.get(key).slice().sort((a, b) => {
        const aTime = taskCompletedInstant(a)?.getTime() || 0;
        const bTime = taskCompletedInstant(b)?.getTime() || 0;
        return bTime - aTime;
      }),
      };
    });
}

export function filterTasksForScope(tasks, {
  scope = 'inbox',
  projectId = '',
  tagFilter = '',
  todayKey = localDateKey(),
} = {}) {
  return (tasks || []).filter((task) => {
    if (scope === 'deleted') {
      if (tagFilter && !(task.tags || []).includes(tagFilter)) return false;
      return isTaskDeleted(task);
    }
    if (isTaskDeleted(task)) return false;
    if (tagFilter && !(task.tags || []).includes(tagFilter)) return false;
    if (scope === 'today') return isTaskDueOnLocalDay(task, todayKey);
    if (scope === 'completed') return isTaskCompleted(task);
    if (scope === 'project' && projectId && task.projectId !== projectId) return false;
    return true;
  });
}
