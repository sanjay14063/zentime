import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase/config';
import { playSound, SOUND_EVENTS, attachClickSounds, unlockAudio, startSessionAudioKeepAlive, stopSessionAudioKeepAlive, requestTimerAlertPermission, notifyTimerComplete } from '../services/soundEngine';
import { currentAuthUid, readUserScopedItem, writeUserScopedItem } from '../services/authSession';
import {
  trackFocusSessionStarted,
  trackFocusSessionCompleted,
  shouldEmitFocusSessionStart,
  shouldEmitFocusSessionComplete,
} from '../services/analytics';
import { persistFocusSessionRecord } from '../services/focusSessionStore';
import { FOCUS_SESSION_PHASE, FOCUS_SESSION_STATUS, shouldPersistSessionOutcome } from '../services/focusSessionRecord';
import {
  computeElapsedMs,
  computeRemainingMs,
  createIdlePomodoroState,
  derivePomodoroClock,
  hydratePomodoroState,
  POMODORO_PHASE,
  POMODORO_STATUS,
  reducePomodoroState,
  serializePomodoroState,
} from '../services/pomodoroTimer';

const STORAGE_KEY = 'zentime_pomodoro_state';
const HANDLED_OUTCOMES_KEY = 'zentime_pomodoro_handled_outcomes';
export const SESSION_OUTCOME_EVENT = 'zentime:session-outcome';

const readHandledOutcomeIds = (uid) => {
  try {
    const raw = readUserScopedItem(HANDLED_OUTCOMES_KEY, uid);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
};

const writeHandledOutcomeIds = (uid, ids) => {
  writeUserScopedItem(HANDLED_OUTCOMES_KEY, JSON.stringify([...ids].slice(-80)), uid);
};

const createInitialState = (uid = currentAuthUid(), now = Date.now()) => {
  if (typeof window === 'undefined' || !uid) {
    return createIdlePomodoroState();
  }

  try {
    const raw = readUserScopedItem(STORAGE_KEY, uid);
    if (!raw) {
      return createIdlePomodoroState();
    }
    return hydratePomodoroState(JSON.parse(raw), now);
  } catch {
    return createIdlePomodoroState();
  }
};

function notifyIfAllowed(title, body) {
  notifyTimerComplete(title, body);
}

const PomodoroContext = createContext(null);

export const PomodoroProvider = ({ children }) => {
  const [state, dispatch] = useReducer(reducePomodoroState, undefined, () => createIdlePomodoroState());
  const [clockMs, setClockMs] = useState(() => Date.now());
  const [isPomodoroFocusMode, setPomodoroFocusMode] = useState(false);
  const intervalRef = useRef(null);
  const completeTimeoutRef = useRef(null);
  const handledOutcomeIdsRef = useRef(new Set());
  const currentUserRef = useRef(null);
  const hydratedUidRef = useRef(null);
  const trackedFocusSessionIdRef = useRef(null);
  const trackedCompleteSessionIdRef = useRef(null);
  const skipHydratedFocusSessionIdRef = useRef(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      currentUserRef.current = user;
      const uid = user?.uid ?? null;
      if (hydratedUidRef.current === uid) return;
      hydratedUidRef.current = uid;
      handledOutcomeIdsRef.current = readHandledOutcomeIds(uid);
      const restored = createInitialState(uid);
      skipHydratedFocusSessionIdRef.current = restored.sessionId ?? null;
      dispatch({ type: 'HYDRATE', payload: serializePomodoroState(restored), now: Date.now() });
      setClockMs(Date.now());
    });
    return unsub;
  }, []);

  useEffect(() => {
    return attachClickSounds({
      enabled: state.settings.soundEnabled,
      volume: state.settings.soundVolume,
      theme: state.settings.soundTheme,
    });
  }, [state.settings.soundEnabled, state.settings.soundVolume, state.settings.soundTheme]);

  useEffect(() => {
    if (state.status === POMODORO_STATUS.RUNNING && state.settings.soundEnabled) {
      startSessionAudioKeepAlive();
      return () => stopSessionAudioKeepAlive();
    }
    stopSessionAudioKeepAlive();
    return undefined;
  }, [state.status, state.settings.soundEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const uid = currentUserRef.current?.uid;
    if (!uid) return;
    writeUserScopedItem(STORAGE_KEY, JSON.stringify(serializePomodoroState(state)), uid);
  }, [state]);

  useEffect(() => {
    if (!shouldEmitFocusSessionStart({
      status: state.status,
      isRunning: state.status === POMODORO_STATUS.RUNNING,
      phase: state.phase,
      sessionType: state.phase,
      sessionId: state.sessionId,
      sessionStartedAt: state.startedAt,
      lastTrackedSessionId: trackedFocusSessionIdRef.current,
      hydratedSessionId: skipHydratedFocusSessionIdRef.current,
    })) {
      if (
        state.status === POMODORO_STATUS.RUNNING
        && state.phase === POMODORO_PHASE.FOCUS
        && state.sessionId
        && skipHydratedFocusSessionIdRef.current === state.sessionId
      ) {
        trackedFocusSessionIdRef.current = state.sessionId;
      }
      return;
    }
    trackedFocusSessionIdRef.current = state.sessionId;
    trackFocusSessionStarted({
      session_type: 'focus',
      duration_seconds: Math.round((state.activeSessionDurationMs || 0) / 1000),
      has_task: Boolean(state.associatedTaskId),
    });
  }, [state.status, state.phase, state.sessionId, state.startedAt, state.activeSessionDurationMs, state.associatedTaskId]);

  useEffect(() => {
    const outcome = state.lastCompletedSession;
    if (!outcome?.sessionId) return;
    if (handledOutcomeIdsRef.current.has(outcome.sessionId)) return;

    handledOutcomeIdsRef.current.add(outcome.sessionId);
    const uid = currentUserRef.current?.uid;
    if (uid) writeHandledOutcomeIds(uid, handledOutcomeIdsRef.current);

    const soundOpts = {
      enabled: state.settings.soundEnabled,
      volume: state.settings.soundVolume,
      theme: state.settings.soundTheme,
    };

    const isCompleted = outcome.outcome === FOCUS_SESSION_STATUS.COMPLETED && !outcome.skipped;
    const isFocus = (outcome.phase || outcome.sessionType) === FOCUS_SESSION_PHASE.FOCUS;

    if (isCompleted) {
      playSound(isFocus ? SOUND_EVENTS.FOCUS_COMPLETE : SOUND_EVENTS.BREAK_COMPLETE, soundOpts);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(SESSION_OUTCOME_EVENT, { detail: outcome }));
      }
      if (isFocus) {
        notifyIfAllowed('Focus session complete', 'Time for a short pause.');
      } else {
        notifyIfAllowed('Break complete', 'Ready when you are.');
      }
    }

    if (shouldEmitFocusSessionComplete({
      outcome,
      lastTrackedSessionId: trackedCompleteSessionIdRef.current,
    })) {
      trackedCompleteSessionIdRef.current = outcome.sessionId;
      trackFocusSessionCompleted({
        session_type: 'focus',
        duration_seconds: Math.round((outcome.elapsedMs || 0) / 1000),
        has_task: Boolean(outcome.associatedTaskId),
      });
    }

    if (!shouldPersistSessionOutcome(outcome)) return;
    const user = currentUserRef.current;
    if (!user) return;

    persistFocusSessionRecord(user.uid, outcome)
      .catch((err) => console.warn('Pomodoro session log failed:', err));
  }, [state.lastCompletedSession, state.settings]);

  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      setClockMs(now);
      const current = stateRef.current;
      if (current.status !== POMODORO_STATUS.RUNNING) return;
      if (computeElapsedMs(current, now) >= (current.activeSessionDurationMs || 0)) {
        dispatch({ type: 'COMPLETE', now });
      }
    };

    if (state.status !== POMODORO_STATUS.RUNNING) {
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      if (completeTimeoutRef.current) {
        window.clearTimeout(completeTimeoutRef.current);
        completeTimeoutRef.current = null;
      }
      return undefined;
    }

    tick();
    intervalRef.current = window.setInterval(tick, 250);
    const remaining = computeRemainingMs(stateRef.current, Date.now());
    completeTimeoutRef.current = window.setTimeout(tick, Math.max(50, remaining + 40));
    const onVisibility = () => {
      tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', tick);
    window.addEventListener('pageshow', tick);

    return () => {
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      if (completeTimeoutRef.current) {
        window.clearTimeout(completeTimeoutRef.current);
        completeTimeoutRef.current = null;
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, [state.status, state.sessionId]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.documentElement.classList.toggle('pomodoro-focus-mode', isPomodoroFocusMode);
    document.body.classList.toggle('pomodoro-focus-mode', isPomodoroFocusMode);
    return () => {
      document.documentElement.classList.remove('pomodoro-focus-mode');
      document.body.classList.remove('pomodoro-focus-mode');
    };
  }, [isPomodoroFocusMode]);

  const soundOpts = useMemo(
    () => ({
      enabled: state.settings.soundEnabled,
      volume: state.settings.soundVolume,
      theme: state.settings.soundTheme,
    }),
    [state.settings.soundEnabled, state.settings.soundVolume, state.settings.soundTheme]
  );

  const actions = useMemo(() => ({
    startTimer: (options = {}) => {
      unlockAudio();
      requestTimerAlertPermission();
      const current = stateRef.current;
      if (current.status !== POMODORO_STATUS.RUNNING) {
        playSound(SOUND_EVENTS.TIMER_START, soundOpts);
      }
      dispatch({
        type: current.status === POMODORO_STATUS.PAUSED ? 'RESUME' : 'START',
        now: Date.now(),
        associatedTaskId: options.associatedTaskId,
        associatedProjectId: options.associatedProjectId,
        durationMs: options.durationMs,
        phase: options.phase,
      });
    },
    pauseTimer: () => dispatch({ type: 'PAUSE', now: Date.now() }),
    resumeTimer: () => {
      unlockAudio();
      requestTimerAlertPermission();
      playSound(SOUND_EVENTS.TIMER_START, soundOpts);
      dispatch({ type: 'RESUME', now: Date.now() });
    },
    quickStartFocus: (durationSeconds, options = {}) => {
      unlockAudio();
      requestTimerAlertPermission();
      playSound(SOUND_EVENTS.TIMER_START, soundOpts);
      const durationMs = durationSeconds == null
        ? undefined
        : Math.max(1, Number(durationSeconds) || 0) * 1000;
      dispatch({
        type: 'START',
        now: Date.now(),
        phase: POMODORO_PHASE.FOCUS,
        durationMs,
        associatedTaskId: options.associatedTaskId,
        associatedProjectId: options.associatedProjectId,
      });
    },
    resetTimer: () => dispatch({ type: 'RESET', now: Date.now() }),
    skipSession: () => dispatch({ type: 'SKIP_SESSION', now: Date.now() }),
    skipBreak: () => dispatch({ type: 'SKIP_BREAK', now: Date.now() }),
    endSession: () => dispatch({ type: 'END_SESSION', now: Date.now() }),
    returnToFocusIdle: () => dispatch({ type: 'RETURN_TO_FOCUS_IDLE' }),
    enterPomodoroFocusMode: () => setPomodoroFocusMode(true),
    exitPomodoroFocusMode: () => setPomodoroFocusMode(false),
    setSettings: (settings) => dispatch({
      type: 'SET_SETTINGS',
      payload: settings,
    }),
    hydrate: (payload) => dispatch({ type: 'HYDRATE', payload, now: Date.now() }),
  }), [soundOpts]);

  const clock = derivePomodoroClock(state, clockMs);

  const value = useMemo(() => ({
    ...state,
    currentSessionType: state.phase,
    isRunning: state.status === POMODORO_STATUS.RUNNING,
    sessionStartedAt: state.startedAt,
    timeRemaining: clock.remainingSeconds,
    remainingMs: clock.remainingMs,
    elapsedMs: clock.elapsedMs,
    progress: clock.progress,
    progressPercent: clock.progressPercent,
    isPomodoroFocusMode,
    ...actions,
    getSessionDuration: () => Math.round((state.activeSessionDurationMs || 0) / 1000),
  }), [state, clock, actions, isPomodoroFocusMode]);

  return (
    <PomodoroContext.Provider value={value}>
      {children}
    </PomodoroContext.Provider>
  );
};

export const usePomodoro = () => {
  const context = useContext(PomodoroContext);
  if (!context) {
    throw new Error('usePomodoro must be used within a PomodoroProvider');
  }
  return context;
};
