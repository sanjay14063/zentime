import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase/config';
import { useAuth } from './AuthContext.jsx';
import { usePomodoro } from './PomodoroContext.jsx';
import { TutorialContext } from './tutorialContext';
import { POMODORO_STATUS } from '../services/pomodoroTimer';
import {
  ONBOARDING_GATE,
  WIZARD_MODE,
  emptyTutorialSession,
  resolveTutorialView,
  scopeTutorialSession,
  shouldAutoOpenWizard,
} from '../services/tutorialState';
import {
  persistOnboardingSkip,
  persistTipDismissal,
  persistTipsEnabled,
} from '../services/tutorialPreferences';

/**
 * Owns onboarding and coach-mark state for the signed-in account. Reads `user_preferences/{uid}`
 * with a live listener so completion and dismissed tips sync across tabs and devices.
 */
export function TutorialProvider({ children }) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const { status, isPomodoroFocusMode } = usePomodoro();
  const pomodoroActive = status === POMODORO_STATUS.RUNNING
    || status === POMODORO_STATUS.PAUSED
    || Boolean(isPomodoroFocusMode);

  const [prefs, setPrefs] = useState(null);
  const [rawSession, setSession] = useState(() => emptyTutorialSession(null));
  const session = scopeTutorialSession(rawSession, uid);

  useEffect(() => {
    if (!uid) return undefined;
    return onSnapshot(
      doc(db, 'user_preferences', uid),
      { includeMetadataChanges: true },
      (snapshot) => {
        setPrefs({
          uid,
          exists: snapshot.exists(),
          data: snapshot.data() ?? null,
          fromCache: snapshot.metadata.fromCache,
          error: false,
        });
      },
      (error) => {
        console.error('Tutorial preferences listener failed:', error);
        setPrefs({ uid, exists: false, data: null, fromCache: false, error: true });
      },
    );
  }, [uid]);

  const updateSession = useCallback((patch) => {
    setSession((current) => {
      const scoped = scopeTutorialSession(current, uid);
      const next = typeof patch === 'function' ? patch(scoped) : patch;
      return { ...scoped, ...next, uid };
    });
  }, [uid]);

  const view = resolveTutorialView({ uid, prefs, session });
  const dismissedKey = view.dismissed.join('|');
  const dismissedTips = useMemo(() => (dismissedKey ? dismissedKey.split('|') : []), [dismissedKey]);
  const autoOpen = shouldAutoOpenWizard({ gate: view.gate, pomodoroActive, handled: session.handled });

  useEffect(() => {
    if (autoOpen) updateSession({ wizard: WIZARD_MODE.FIRST_RUN, handled: true });
  }, [autoOpen, updateSession]);

  const openWalkthrough = useCallback(() => {
    updateSession({
      wizard: view.gate === ONBOARDING_GATE.HIDE ? WIZARD_MODE.RESTART : WIZARD_MODE.FIRST_RUN,
      handled: true,
    });
  }, [updateSession, view.gate]);

  const finishWalkthrough = useCallback(({ tipsEnabled }) => {
    updateSession({ wizard: null, handled: true, tipsEnabled: Boolean(tipsEnabled), dismissed: [] });
  }, [updateSession]);

  const skipWalkthrough = useCallback(() => {
    const mode = session.wizard;
    updateSession((current) => ({
      wizard: null,
      handled: true,
      tipsEnabled: mode === WIZARD_MODE.RESTART ? current.tipsEnabled : true,
    }));
    persistOnboardingSkip(uid, { mode }).catch((error) => {
      console.error('Could not record skipped onboarding:', error);
    });
  }, [session.wizard, uid, updateSession]);

  const dismissTip = useCallback((tipId) => {
    updateSession((current) => ({ dismissed: [...new Set([...current.dismissed, tipId])] }));
    persistTipDismissal(uid, tipId).catch((error) => {
      console.error('Could not save dismissed tip:', error);
    });
  }, [uid, updateSession]);

  const setTipsEnabled = useCallback((enabled) => {
    updateSession({ tipsEnabled: Boolean(enabled) });
    persistTipsEnabled(uid, enabled).catch((error) => {
      console.error('Could not save tip preference:', error);
    });
  }, [uid, updateSession]);

  const value = useMemo(() => ({
    uid,
    gate: view.gate,
    wizardMode: session.wizard,
    wizardOpen: Boolean(session.wizard),
    pomodoroActive,
    tipsReady: view.tipsReady,
    tipsEnabled: view.tipsEnabled,
    dismissedTips,
    openWalkthrough,
    finishWalkthrough,
    skipWalkthrough,
    dismissTip,
    setTipsEnabled,
  }), [
    uid,
    view.gate,
    view.tipsReady,
    view.tipsEnabled,
    dismissedTips,
    session.wizard,
    pomodoroActive,
    openWalkthrough,
    finishWalkthrough,
    skipWalkthrough,
    dismissTip,
    setTipsEnabled,
  ]);

  return <TutorialContext.Provider value={value}>{children}</TutorialContext.Provider>;
}

export default TutorialProvider;
