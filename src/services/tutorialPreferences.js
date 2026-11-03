import { arrayUnion, doc, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { COACH_MARK_IDS } from './tutorialContent.js';
import { WIZARD_MODE } from './tutorialState.js';

/**
 * Writes for `user_preferences/{uid}`. Each one is a merge that names only onboarding and
 * `tutorial.*` fields, so schedule conflicts, streak data and anything else on the document is left
 * alone. `userId` is included because the security rules require it on create.
 */

const prefsRef = (uid) => doc(db, 'user_preferences', uid);

/**
 * Finishing the walkthrough. A first run records completion; a restart only refreshes tip settings
 * so the original completion timestamp is kept.
 */
export function buildOnboardingFinishUpdate({ uid, mode, tipsEnabled, now = new Date() }) {
  const update = {
    userId: uid,
    onboardingCompleted: true,
    tutorial: { tipsEnabled: Boolean(tipsEnabled), dismissedTips: [] },
  };
  if (mode !== WIZARD_MODE.RESTART) update.onboardingCompletedAt = now.toISOString();
  return update;
}

/**
 * Skipping the first run still marks onboarding done so it doesn't reopen on every login. Tips stay
 * on: they are the lighter way to learn the app and each one can be dismissed or turned off.
 * Skipping a restarted walkthrough changes nothing.
 */
export function buildOnboardingSkipUpdate({ uid, mode, now = new Date() }) {
  if (mode === WIZARD_MODE.RESTART) return null;
  return {
    userId: uid,
    onboardingCompleted: true,
    onboardingCompletedAt: now.toISOString(),
    tutorial: { tipsEnabled: true },
  };
}

export function buildTipDismissalUpdate(uid, tipId) {
  if (!COACH_MARK_IDS.includes(tipId)) return null;
  return { userId: uid, tutorial: { dismissedTips: arrayUnion(tipId) } };
}

export function buildTipsEnabledUpdate(uid, enabled) {
  return { userId: uid, tutorial: { tipsEnabled: Boolean(enabled) } };
}

async function write(uid, update) {
  if (!uid || !update) return false;
  await setDoc(prefsRef(uid), update, { merge: true });
  return true;
}

export const persistOnboardingFinish = (uid, options) =>
  write(uid, buildOnboardingFinishUpdate({ uid, ...options }));

export const persistOnboardingSkip = (uid, options) =>
  write(uid, buildOnboardingSkipUpdate({ uid, ...options }));

export const persistTipDismissal = (uid, tipId) => write(uid, buildTipDismissalUpdate(uid, tipId));

export const persistTipsEnabled = (uid, enabled) => write(uid, buildTipsEnabledUpdate(uid, enabled));
