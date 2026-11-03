/**
 * Streak milestones and their cosmetic rewards — the single place they are defined.
 *
 * A milestone is reached when a streak run (as computed by `computeStreak`) reaches `days`.
 * The count is the existing streak count: focus days only. A grace day inside the run keeps it
 * unbroken but never adds a day, and the history records how many grace days the run used so
 * the UI can tell them apart. Rewards are badges, flame accents and a short message; there are
 * no points, purchases, or rankings, and nothing is earned for opening the app.
 *
 * Earned milestones are stored in `user_preferences.streak.milestones` as
 * `{ [days]: { reachedOn, graceDays } }` and are never removed once recorded.
 */
import { daysBetweenDateKeys } from '../execution/utils/dates.js';

export const DEFAULT_FLAME_ACCENT = 'classic';

export const STREAK_MILESTONES = Object.freeze([
  {
    days: 3,
    badge: 'Kindled',
    accent: 'twilight',
    message: 'Three days in a row. A rhythm is forming.',
  },
  {
    days: 7,
    badge: 'Steady Week',
    accent: 'tide',
    message: 'A full week of focus. Short sessions count just as much.',
  },
  {
    days: 14,
    badge: 'Fortnight',
    accent: 'aurora',
    message: 'Two weeks of showing up. Keep your breaks in the plan.',
  },
  {
    days: 30,
    badge: 'Month of Focus',
    accent: 'nebula',
    message: 'Thirty days. Consistency matters more than long hours.',
  },
  {
    days: 60,
    badge: 'Deep Rhythm',
    accent: 'starlight',
    message: 'Sixty days of steady practice. Rest is part of it.',
  },
  {
    days: 100,
    badge: 'Hundred Days',
    accent: 'halo',
    message: 'One hundred days. A habit built at a sustainable pace.',
  },
].map((milestone) => Object.freeze(milestone)));

export const STREAK_MILESTONE_DAYS = Object.freeze(STREAK_MILESTONES.map((m) => m.days));

export const FLAME_ACCENTS = Object.freeze([
  { id: DEFAULT_FLAME_ACCENT, label: 'Classic', unlockedBy: null },
  ...STREAK_MILESTONES.map((m) => ({
    id: m.accent,
    label: m.accent.charAt(0).toUpperCase() + m.accent.slice(1),
    unlockedBy: m.days,
  })),
].map((accent) => Object.freeze(accent)));

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * First time each milestone was reached in the streak history.
 *
 * @param {{ activityDates: string[], runs: Array<{ start: string, end: string, days: number, graceDates: string[] }> }} streak
 * @returns {Array<{ days: number, reachedOn: string, graceDays: number }>}
 */
export function reachedMilestones(streak) {
  const reached = [];
  const runs = streak?.runs ?? [];
  const activity = streak?.activityDates ?? [];

  STREAK_MILESTONE_DAYS.forEach((days) => {
    const run = runs.find((candidate) => candidate.days >= days);
    if (!run) return;
    const runDates = activity.filter((key) => key >= run.start && key <= run.end);
    const reachedOn = runDates[days - 1];
    if (!reachedOn) return;
    reached.push({
      days,
      reachedOn,
      graceDays: run.graceDates.filter((key) => key < reachedOn).length,
    });
  });
  return reached;
}

/** Earned milestones from stored preferences; unknown shapes are ignored. */
export function sanitizeEarnedMilestones(value) {
  const earned = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return earned;
  STREAK_MILESTONE_DAYS.forEach((days) => {
    const entry = value[String(days)];
    if (!entry || typeof entry !== 'object' || !DATE_KEY_RE.test(entry.reachedOn ?? '')) return;
    const graceDays = Number(entry.graceDays);
    earned[days] = {
      days,
      reachedOn: entry.reachedOn,
      graceDays: Number.isInteger(graceDays) && graceDays >= 0 ? graceDays : 0,
    };
  });
  return earned;
}

/** Reached milestones that are not yet recorded. */
export function unrecordedMilestones(reached, earned) {
  return reached.filter((milestone) => !earned[milestone.days]);
}

/**
 * Recorded milestones worth announcing: reached today or yesterday (a session finished just
 * before midnight). Older ones found in history are recorded silently.
 */
export function milestonesToAnnounce(recorded, todayKey) {
  return recorded.filter((m) => {
    const age = daysBetweenDateKeys(m.reachedOn, todayKey);
    return age >= 0 && age <= 1;
  });
}

export function milestoneAnnouncement(recorded) {
  const top = [...recorded].sort((a, b) => b.days - a.days)[0];
  const config = STREAK_MILESTONES.find((m) => m.days === top?.days);
  if (!config) return null;
  return `${config.days}-day streak: ${config.badge} badge earned. ${config.message}`;
}

/**
 * Display model: recorded milestones win over freshly computed ones, so earned rewards
 * survive history changes and other devices.
 */
export function buildMilestoneView({ streak, earned = {} }) {
  const reached = Object.fromEntries(reachedMilestones(streak).map((m) => [m.days, m]));
  const current = streak?.currentStreak ?? 0;
  const milestones = STREAK_MILESTONES.map((config) => {
    const record = earned[config.days] ?? reached[config.days] ?? null;
    return {
      ...config,
      earned: Boolean(record),
      reachedOn: record?.reachedOn ?? null,
      graceDays: record?.graceDays ?? 0,
      remaining: record ? 0 : Math.max(0, config.days - current),
    };
  });
  const history = milestones
    .filter((m) => m.earned)
    .sort((a, b) => (a.reachedOn === b.reachedOn ? a.days - b.days : a.reachedOn.localeCompare(b.reachedOn)));
  return { milestones, history };
}

export function unlockedAccents(milestoneView) {
  const earnedDays = new Set(milestoneView.milestones.filter((m) => m.earned).map((m) => m.days));
  return FLAME_ACCENTS.filter((accent) => accent.unlockedBy == null || earnedDays.has(accent.unlockedBy));
}

/** The chosen accent if it is unlocked, otherwise the default. */
export function resolveFlameAccent(selected, milestoneView) {
  return unlockedAccents(milestoneView).some((accent) => accent.id === selected)
    ? selected
    : DEFAULT_FLAME_ACCENT;
}
