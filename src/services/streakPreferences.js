import { arrayUnion, doc, runTransaction, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { sanitizeGraceLedger } from './streaks.js';
import { FLAME_ACCENTS, sanitizeEarnedMilestones, unrecordedMilestones } from './streakMilestones.js';

/**
 * Streak state stored in the shared `user_preferences/{uid}` document:
 *   streak.graceDates  — local date keys of consumed grace days (at most one per 7 days).
 *   streak.milestones  — `{ [days]: { reachedOn, graceDays } }`, written once per milestone.
 *   streak.flameAccent — chosen cosmetic flame accent id.
 *
 * The document has several writers, so updates are field-level merges: `setDoc(..., { merge: true })`
 * (with `arrayUnion` for the ledger). Milestones are added in a transaction that skips any
 * milestone already present, so concurrent tabs record — and announce — each one once.
 */
export const STREAK_PREFERENCES_FIELD = 'streak';

const preferencesRef = (userId) => doc(db, 'user_preferences', userId);

export function readGraceLedger(preferences) {
  return sanitizeGraceLedger(preferences?.[STREAK_PREFERENCES_FIELD]?.graceDates);
}

export function readEarnedMilestones(preferences) {
  return sanitizeEarnedMilestones(preferences?.[STREAK_PREFERENCES_FIELD]?.milestones);
}

export function readFlameAccent(preferences) {
  const accent = preferences?.[STREAK_PREFERENCES_FIELD]?.flameAccent;
  return FLAME_ACCENTS.some((item) => item.id === accent) ? accent : null;
}

export function buildGraceLedgerUpdate(userId, graceDates) {
  return {
    userId,
    [STREAK_PREFERENCES_FIELD]: { graceDates: arrayUnion(...sanitizeGraceLedger(graceDates)) },
  };
}

export function buildMilestonesUpdate(userId, milestones) {
  return {
    userId,
    [STREAK_PREFERENCES_FIELD]: {
      milestones: Object.fromEntries(milestones.map((m) => [
        String(m.days),
        { reachedOn: m.reachedOn, graceDays: m.graceDays },
      ])),
    },
  };
}

export async function persistGraceDates(userId, graceDates) {
  const dates = sanitizeGraceLedger(graceDates);
  if (!userId || dates.length === 0) return false;
  await setDoc(preferencesRef(userId), buildGraceLedgerUpdate(userId, dates), { merge: true });
  return true;
}

/**
 * Record reached milestones that are not stored yet.
 * @returns {Promise<Array<{ days: number, reachedOn: string, graceDays: number }>>} The
 *   milestones this call recorded; empty when another tab or device already did.
 */
export async function recordMilestones(userId, reached) {
  if (!userId || !reached?.length) return [];
  const ref = preferencesRef(userId);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    const earned = readEarnedMilestones(snapshot.exists() ? snapshot.data() : {});
    const fresh = unrecordedMilestones(reached, earned);
    if (fresh.length > 0) {
      transaction.set(ref, buildMilestonesUpdate(userId, fresh), { merge: true });
    }
    return fresh;
  });
}

export async function persistFlameAccent(userId, accent) {
  if (!userId || !FLAME_ACCENTS.some((item) => item.id === accent)) return false;
  await setDoc(
    preferencesRef(userId),
    { userId, [STREAK_PREFERENCES_FIELD]: { flameAccent: accent } },
    { merge: true },
  );
  return true;
}
