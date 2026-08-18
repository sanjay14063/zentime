import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, addDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { playSound, SOUND_EVENTS, attachClickSounds } from '../services/soundEngine';

const STORAGE_KEY = 'zentime_pomodoro_state';

const defaultSettings = {
  focusDuration: 25 * 60,
  shortBreakDuration: 5 * 60,
  longBreakDuration: 15 * 60,
  longBreakInterval: 4,
  autoStartBreaks: false,
  autoStartPomodoros: false,
  soundEnabled: true,
  soundVolume: 0.4,
  soundTheme: 'moderate',
};

const getSessionDuration = (sessionType, settings) => {
  switch (sessionType) {
    case 'shortBreak':
      return settings.shortBreakDuration;
    case 'longBreak':
      return settings.longBreakDuration;
    case 'focus':
    default:
      return settings.focusDuration;
  }
};

const getNextSessionType = (sessionType, sessionCount, settings) => {
  if (sessionType === 'focus') {
    const nextCount = sessionCount + 1;
    return nextCount % settings.longBreakInterval === 0 ? 'longBreak' : 'shortBreak';
  }
  return 'focus';
};

const clampSeconds = (value) => Math.max(0, Math.floor(Number(value) || 0));

const shallowEqual = (a = {}, b = {}) => {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => a[key] === b[key]);
};

const createInitialState = () => {
  if (typeof window === 'undefined') {
    return {
      isRunning: false,
      currentSessionType: 'focus',
      timeRemaining: defaultSettings.focusDuration,
      sessionCount: 0,
      settings: defaultSettings,
      sessionStartedAt: null,
      lastCompletedSession: null,
    };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        isRunning: false,
        currentSessionType: 'focus',
        timeRemaining: defaultSettings.focusDuration,
        sessionCount: 0,
        settings: defaultSettings,
        sessionStartedAt: null,
        lastCompletedSession: null,
      };
    }

    const parsed = JSON.parse(raw);
    return {
      isRunning: !!parsed.isRunning,
      currentSessionType: parsed.currentSessionType || 'focus',
      timeRemaining: clampSeconds(parsed.timeRemaining ?? defaultSettings.focusDuration),
      sessionCount: Number(parsed.sessionCount || 0),
      settings: { ...defaultSettings, ...(parsed.settings || {}) },
      sessionStartedAt: parsed.sessionStartedAt || null,
      lastCompletedSession: parsed.lastCompletedSession || null,
    };
  } catch (error) {
    return {
      isRunning: false,
      currentSessionType: 'focus',
      timeRemaining: defaultSettings.focusDuration,
      sessionCount: 0,
      settings: defaultSettings,
      sessionStartedAt: null,
      lastCompletedSession: null,
    };
  }
};

const initialState = createInitialState();

const PomodoroContext = createContext(null);

const reducer = (state, action) => {
  switch (action.type) {
    case 'HYDRATE':
      return { ...state, ...action.payload };

    case 'SET_SETTINGS': {
      const nextSettings = { ...state.settings, ...action.payload };
      if (shallowEqual(nextSettings, state.settings)) {
        return state;
      }
      const currentDuration = getSessionDuration(state.currentSessionType, nextSettings);
      const shouldResyncTime = !state.isRunning || action.syncTimeRemaining;

      return {
        ...state,
        settings: nextSettings,
        timeRemaining: shouldResyncTime ? currentDuration : state.timeRemaining,
      };
    }

    case 'START':
      return {
        ...state,
        isRunning: true,
        timeRemaining: state.timeRemaining > 0
          ? state.timeRemaining
          : getSessionDuration(state.currentSessionType, state.settings),
        sessionStartedAt: state.sessionStartedAt || Date.now(),
        lastCompletedSession: null,
      };

    case 'QUICK_START_FOCUS':
      return {
        ...state,
        isRunning: true,
        currentSessionType: 'focus',
        timeRemaining: action.durationSeconds || state.settings.focusDuration,
        sessionStartedAt: Date.now(),
        lastCompletedSession: null,
      };

    case 'PAUSE':
      return {
        ...state,
        isRunning: false,
      };

    case 'RESET':
      return {
        ...state,
        isRunning: false,
        currentSessionType: 'focus',
        timeRemaining: state.settings.focusDuration,
        sessionCount: 0,
        sessionStartedAt: null,
        lastCompletedSession: null,
      };

    case 'TICK': {
      if (!state.isRunning || state.timeRemaining <= 0) return state;

      const nextRemaining = state.timeRemaining - 1;
      if (nextRemaining > 0) {
        return {
          ...state,
          timeRemaining: nextRemaining,
        };
      }

      const completedSessionType = state.currentSessionType;
      const completedAt = Date.now();
      const nextCount = completedSessionType === 'focus' ? state.sessionCount + 1 : state.sessionCount;
      const nextSessionType = getNextSessionType(completedSessionType, state.sessionCount, state.settings);
      const nextDuration = getSessionDuration(nextSessionType, state.settings);
      const shouldAutoStart =
        (nextSessionType === 'focus' && state.settings.autoStartPomodoros) ||
        (nextSessionType !== 'focus' && state.settings.autoStartBreaks);

      return {
        ...state,
        isRunning: shouldAutoStart,
        currentSessionType: nextSessionType,
        timeRemaining: nextDuration,
        sessionCount: nextCount,
        sessionStartedAt: shouldAutoStart ? completedAt : null,
        lastCompletedSession: {
          sessionType: completedSessionType,
          completedAt,
          sessionCount: nextCount,
        },
      };
    }

    case 'SKIP_SESSION': {
      const completedSessionType = state.currentSessionType;
      const completedAt = Date.now();
      const shouldIncrement = completedSessionType === 'focus' ? false : false;
      const nextSessionType = getNextSessionType(completedSessionType, state.sessionCount, state.settings);
      const nextDuration = getSessionDuration(nextSessionType, state.settings);

      return {
        ...state,
        isRunning: false,
        currentSessionType: nextSessionType,
        timeRemaining: nextDuration,
        sessionCount: shouldIncrement ? state.sessionCount + 1 : state.sessionCount,
        sessionStartedAt: null,
        lastCompletedSession: {
          sessionType: completedSessionType,
          completedAt,
          skipped: true,
          sessionCount: state.sessionCount,
        },
      };
    }

    case 'END_SESSION':
      return {
        ...state,
        isRunning: false,
        currentSessionType: 'focus',
        timeRemaining: state.settings.focusDuration,
        sessionStartedAt: null,
        lastCompletedSession: state.currentSessionType === 'focus' ? {
          sessionType: 'focus',
          completedAt: Date.now(),
          skipped: true,
          sessionCount: state.sessionCount,
        } : null,
      };

    case 'RETURN_TO_FOCUS_IDLE':
      return {
        ...state,
        isRunning: false,
        currentSessionType: 'focus',
        timeRemaining: state.settings.focusDuration,
        sessionStartedAt: null,
      };

    default:
      return state;
  }
};

export const PomodoroProvider = ({ children }) => {
  const [state, dispatch] = useReducer(reducer, initialState);
  const intervalRef = useRef(null);
  const lastNotificationRef = useRef(null);
  const lastPersistedSessionRef = useRef(null);
  const currentUserRef = useRef(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      currentUserRef.current = user;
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
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      // Ignore persistence failures.
    }
  }, [state]);

  useEffect(() => {
    if (!state.lastCompletedSession) return;

    const completedAt = state.lastCompletedSession.completedAt;
    if (lastNotificationRef.current === completedAt) return;
    lastNotificationRef.current = completedAt;

    const soundOpts = {
      enabled: state.settings.soundEnabled,
      volume: state.settings.soundVolume,
      theme: state.settings.soundTheme,
    };

    if (state.lastCompletedSession.skipped) {
      playSound(SOUND_EVENTS.TIMER_END, soundOpts);
    } else {
      playSound(SOUND_EVENTS.SESSION_COMPLETE, soundOpts);
    }

    if (lastPersistedSessionRef.current === completedAt) return;
    lastPersistedSessionRef.current = completedAt;

    const user = currentUserRef.current;
    if (!user) return;

    const sessionType = state.lastCompletedSession.sessionType || 'focus';
    const durationMinutes = Math.round(
      getSessionDuration(sessionType, state.settings) / 60
    );

    addDoc(collection(db, 'pomodoro_sessions'), {
      userId: user.uid,
      sessionType,
      duration: durationMinutes,
      completed: !state.lastCompletedSession.skipped,
      skipped: Boolean(state.lastCompletedSession.skipped),
      createdAt: new Date(completedAt).toISOString(),
    }).catch((err) => console.warn('Pomodoro session log failed:', err));
  }, [state.lastCompletedSession, state.settings]);

  useEffect(() => {
    if (!state.isRunning) {
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return undefined;
    }

    if (intervalRef.current) {
      window.clearInterval(intervalRef.current);
    }

    intervalRef.current = window.setInterval(() => {
      dispatch({ type: 'TICK' });
    }, 1000);

    return () => {
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [state.isRunning]);

  const soundOpts = useMemo(
    () => ({
      enabled: state.settings.soundEnabled,
      volume: state.settings.soundVolume,
      theme: state.settings.soundTheme,
    }),
    [state.settings.soundEnabled, state.settings.soundVolume, state.settings.soundTheme]
  );

  const actions = useMemo(() => ({
    startTimer: () => {
      playSound(SOUND_EVENTS.TIMER_START, soundOpts);
      dispatch({ type: 'START' });
    },
    quickStartFocus: (durationSeconds) => {
      playSound(SOUND_EVENTS.TIMER_START, soundOpts);
      dispatch({ type: 'QUICK_START_FOCUS', durationSeconds });
    },
    pauseTimer: () => dispatch({ type: 'PAUSE' }),
    resetTimer: () => dispatch({ type: 'RESET' }),
    skipSession: () => dispatch({ type: 'SKIP_SESSION' }),
    endSession: () => dispatch({ type: 'END_SESSION' }),
    returnToFocusIdle: () => dispatch({ type: 'RETURN_TO_FOCUS_IDLE' }),
    setSettings: (settings, options = {}) => dispatch({
      type: 'SET_SETTINGS',
      payload: settings,
      syncTimeRemaining: options.syncTimeRemaining ?? false,
    }),
    hydrate: (payload) => dispatch({ type: 'HYDRATE', payload }),
  }), [soundOpts]);

  const value = useMemo(() => ({
    ...state,
    ...actions,
    getSessionDuration: () => getSessionDuration(state.currentSessionType, state.settings),
  }), [state, actions]);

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
