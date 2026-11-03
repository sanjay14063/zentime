import { format } from 'date-fns';
import { STREAK_STATUS } from './streaks.js';

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function dateLabel(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return format(new Date(year, month - 1, day), 'EEE, MMM d');
}

/** Visual intensity of the header flame. */
export function streakTone(status) {
  if (status === STREAK_STATUS.ACTIVE) return 'active';
  if (status === STREAK_STATUS.AT_RISK || status === STREAK_STATUS.PRESERVED) return 'risk';
  return 'inactive';
}

export function streakFlameSummary(streak) {
  const days = plural(streak.currentStreak, 'day');
  switch (streak.status) {
    case STREAK_STATUS.ACTIVE:
      return `Focus streak: ${days}, focused today`;
    case STREAK_STATUS.AT_RISK:
      return `Focus streak: ${days}, focus today to keep it`;
    case STREAK_STATUS.PRESERVED:
      return `Focus streak: ${days}, protected by a grace day if you focus today`;
    default:
      return 'No active focus streak';
  }
}

export function streakStatusMessage(streak) {
  switch (streak.status) {
    case STREAK_STATUS.ACTIVE:
      return 'You focused today. Your streak is safe until tomorrow.';
    case STREAK_STATUS.AT_RISK:
      return `Complete a focus session before midnight to make it ${plural(streak.currentStreak + 1, 'day')}.`;
    case STREAK_STATUS.PRESERVED:
      return `You missed yesterday. Complete a focus session before midnight and a grace day will cover it, keeping your ${streak.currentStreak}-day streak.`;
    case STREAK_STATUS.BROKEN:
      return `Your ${streak.previousStreak}-day streak ended. Complete a focus session to start a new one.`;
    default:
      return 'Complete a focus session to start your streak.';
  }
}

export function graceStatusMessage(streak) {
  if (streak.pendingGraceDate) return 'Your grace day is holding yesterday open.';
  if (streak.graceAvailable) return 'Grace day available.';
  return `Next grace day available ${dateLabel(streak.nextGraceDate)}.`;
}
