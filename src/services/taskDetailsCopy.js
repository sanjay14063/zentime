/**
 * Human-readable copy for task details / scheduling explanations.
 *
 * @module services/taskDetailsCopy
 */

/** @typedef {import('../execution/models/TaskScheduleExplanation.ts').TaskScheduleExplanation} TaskScheduleExplanation */

const REASON_REWRITES = [
  [/protected in a long uninterrupted block for deep work/i, 'You have enough uninterrupted time here to make meaningful progress.'],
  [/limited free time this week/i, 'Busy week ahead'],
  [/calendar pressure/i, 'Busy day'],
  [/good fit for available focus time/i, "Fits today's available time"],
  [/duration fit/i, "Fits today's available time"],
  [/placed in a peak focus window for demanding work/i, 'Strong focus window for deep work'],
  [/scheduled today to keep the plan actionable/i, 'Best slot available today'],
  [/placed on today because executable work should not leave today empty/i, 'Makes the most of today'],
  [/alternates with previous block for cognitive balance/i, 'Balanced with what came before'],
  [/adds project variety to the day/i, 'Mixes up your projects today'],
  [/long task split for focus/i, 'Split into a manageable focus chunk'],
  [/dependencies completed/i, 'Ready now that prerequisites are done'],
  [/overdue — prioritized for catch-up/i, 'Overdue — bumped up to catch up'],
  [/could not find an open slot/i, 'No open slot found this week'],
  [/starts \d+ min after/i, 'Scheduled after your previous commitment'],
  [/starts right after/i, 'Scheduled right after your previous commitment'],
  [/finishes before .* starts at/i, 'Ends before your next commitment'],
  [/batched with .* in a \d+-minute .* session/i, 'Grouped with related work in one session'],
  [/fills a \d+-minute .* session on its own/i, 'Gets a dedicated focus session'],
  [/scheduled (on )?\w+ at \d{2}:\d{2}/i, 'Placed in the best available window'],
  [/fits the \d+-minute open window from/i, 'Uses an open window in your day'],
  [/fits available \d+-minute block/i, 'Uses an open window in your day'],
  [/opens the day at/i, 'First focus block of the day'],
  [/closes the day, ending at/i, 'Last focus block of the day'],
];

/**
 * @param {string} message
 * @returns {string}
 */
export function humanizeSchedulingReason(message) {
  if (!message) return '';
  let text = message.trim();
  for (const [pattern, replacement] of REASON_REWRITES) {
    if (pattern.test(text)) {
      text = replacement;
      break;
    }
  }
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * One-sentence summary for the default view.
 *
 * @param {TaskScheduleExplanation|null|undefined} explanation
 * @param {string} [fallbackWhy]
 * @returns {string}
 */
export function getTaskDetailsSummary(explanation, fallbackWhy = '') {
  if (explanation?.status === 'blocked' && explanation.blockedReason) {
    return humanizeSchedulingReason(explanation.blockedReason);
  }

  if (explanation?.summary) {
    const parts = explanation.summary.split(' · ').map(humanizeSchedulingReason);
    return parts[0] || parts.join(' ');
  }

  if (fallbackWhy) {
    return humanizeSchedulingReason(fallbackWhy);
  }

  return 'Scheduled in your best available focus window.';
}

/**
 * Concise bullet reasons for progressive disclosure (max 6).
 *
 * @param {TaskScheduleExplanation|null|undefined} explanation
 * @returns {string[]}
 */
export function getSchedulingReasonBullets(explanation) {
  if (!explanation) return [];

  const raw = explanation.schedulingReasons?.length
    ? explanation.schedulingReasons
    : explanation.placement?.factors?.map((f) => f.message) ?? [];

  const humanized = raw
    .map(humanizeSchedulingReason)
    .filter(Boolean);

  const unique = [];
  const seen = new Set();
  for (const item of humanized) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }

  return unique.slice(0, 6);
}

/**
 * @param {string} dateKey
 * @param {number} startMinutes
 * @param {number} endMinutes
 * @param {string} [referenceDateKey]
 * @returns {string}
 */
export function formatScheduledTimeLabel(dateKey, startMinutes, endMinutes, referenceDateKey) {
  const formatClock = (minutes) => {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const today = referenceDateKey ?? new Date().toISOString().slice(0, 10);
  let dayLabel = 'Today';
  if (dateKey !== today) {
    const [y, m, d] = dateKey.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (date.toDateString() === tomorrow.toDateString()) {
      dayLabel = 'Tomorrow';
    } else {
      dayLabel = date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    }
  }

  return `${dayLabel} • ${formatClock(startMinutes)}–${formatClock(endMinutes)}`;
}

/**
 * @param {Object} task
 * @param {Object} [block]
 * @returns {string}
 */
export function formatEstimatedDuration(task, block) {
  const blockMinutes = Math.max(0, (block?.endMinutes ?? 0) - (block?.startMinutes ?? 0));
  if (blockMinutes > 0) return `${blockMinutes} min`;
  if (task?.estimatedDuration) return `${task.estimatedDuration} min`;
  if (task?.estimated_duration) return `${task.estimated_duration} min`;
  return '—';
}
