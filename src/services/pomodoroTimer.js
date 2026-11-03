import {
  COMPLETION_TOLERANCE_MS,
  FOCUS_SESSION_STATUS,
  MIN_INTERRUPT_PERSIST_MS,
  reachedConfiguredDuration,
} from './focusSessionRecord.js';

export const POMODORO_PHASE = {
  FOCUS: 'focus',
  SHORT_BREAK: 'shortBreak',
  LONG_BREAK: 'longBreak',
};

export const POMODORO_STATUS = {
  IDLE: 'idle',
  RUNNING: 'running',
  PAUSED: 'paused',
  COMPLETED: 'completed',
};

export const DEFAULT_POMODORO_SETTINGS = {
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

export function mergePomodoroSettings(settings) {
  return { ...DEFAULT_POMODORO_SETTINGS, ...(settings || {}) };
}

export function getPhaseDurationSeconds(phase, settings) {
  const merged = mergePomodoroSettings(settings);
  switch (phase) {
    case POMODORO_PHASE.SHORT_BREAK:
      return Math.max(1, Math.floor(Number(merged.shortBreakDuration) || 0));
    case POMODORO_PHASE.LONG_BREAK:
      return Math.max(1, Math.floor(Number(merged.longBreakDuration) || 0));
    case POMODORO_PHASE.FOCUS:
    default:
      return Math.max(1, Math.floor(Number(merged.focusDuration) || 0));
  }
}

export function getPhaseDurationMs(phase, settings) {
  return getPhaseDurationSeconds(phase, settings) * 1000;
}

export function getLongBreakInterval(settings) {
  const merged = mergePomodoroSettings(settings);
  return Math.max(1, Math.floor(Number(merged.longBreakInterval) || 4));
}

export function getNextPhase(phase, sessionCount, settings) {
  const interval = getLongBreakInterval(settings);
  if (phase === POMODORO_PHASE.FOCUS) {
    const nextCount = sessionCount + 1;
    return nextCount % interval === 0
      ? POMODORO_PHASE.LONG_BREAK
      : POMODORO_PHASE.SHORT_BREAK;
  }
  return POMODORO_PHASE.FOCUS;
}

/**
 * Position in the configured Focus → … → Long break cycle.
 * Uses completed focus sessionCount from timer state, not UI mounts.
 */
export function describePomodoroCycle(state = {}, settings = state.settings) {
  const interval = getLongBreakInterval(settings);
  const sessionCount = Math.max(0, Math.floor(Number(state.sessionCount) || 0));
  const phase = state.phase || state.currentSessionType || POMODORO_PHASE.FOCUS;
  const completedInCycle = sessionCount % interval;
  const isBreak = phase === POMODORO_PHASE.SHORT_BREAK || phase === POMODORO_PHASE.LONG_BREAK;
  const isLongBreak = phase === POMODORO_PHASE.LONG_BREAK;

  const currentFocusIndex = isLongBreak
    ? interval
    : (isBreak ? completedInCycle : completedInCycle + 1);
  const nextFocusIndex = isLongBreak ? 1 : Math.min(interval, completedInCycle + 1);
  const remainingIncludingCurrent = isLongBreak
    ? 0
    : (isBreak ? interval - completedInCycle : interval - completedInCycle);
  const remainingAfterCurrent = isLongBreak
    ? 0
    : Math.max(0, remainingIncludingCurrent - (isBreak ? 0 : 1));

  const dots = Array.from({ length: interval }, (_, index) => {
    const position = index + 1;
    if (isLongBreak || position <= completedInCycle) return 'complete';
    if (!isBreak && position === currentFocusIndex) return 'current';
    return 'upcoming';
  });

  let tertiary = '';
  if (isLongBreak) {
    tertiary = `Next: Focus session 1 of ${interval}`;
  } else if (isBreak) {
    tertiary = remainingIncludingCurrent === 1
      ? `Next: Focus session ${nextFocusIndex} of ${interval} · then long break`
      : `Next: Focus session ${nextFocusIndex} of ${interval} · ${remainingIncludingCurrent} until long break`;
  } else if (remainingAfterCurrent === 0) {
    tertiary = `This cycle ${currentFocusIndex} of ${interval} · long break after this`;
  } else {
    tertiary = `This cycle ${currentFocusIndex} of ${interval} · ${remainingAfterCurrent} until long break`;
  }

  return {
    interval,
    sessionCount,
    phase,
    completedInCycle: isLongBreak ? interval : completedInCycle,
    currentFocusIndex,
    nextFocusIndex,
    remainingFocusUntilLongBreak: remainingIncludingCurrent,
    remainingAfterCurrent,
    dots,
    tertiary,
  };
}

export function createSessionId(now = Date.now()) {
  return `pomo_${now}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createIdlePomodoroState(settings = DEFAULT_POMODORO_SETTINGS, extras = {}) {
  const merged = mergePomodoroSettings(settings);
  const phase = extras.phase || POMODORO_PHASE.FOCUS;
  return {
    phase,
    status: POMODORO_STATUS.IDLE,
    activeSessionDurationMs: getPhaseDurationMs(phase, merged),
    startedAt: null,
    accumulatedElapsedMs: 0,
    associatedTaskId: extras.associatedTaskId ?? null,
    associatedProjectId: extras.associatedProjectId ?? null,
    sessionId: null,
    sessionStartedAt: null,
    sessionCount: extras.sessionCount ?? 0,
    settings: merged,
    lastCompletedSession: extras.lastCompletedSession ?? null,
  };
}

export function computeElapsedMs(state, now = Date.now()) {
  const duration = Math.max(0, Number(state.activeSessionDurationMs) || 0);
  const accumulated = Math.max(0, Number(state.accumulatedElapsedMs) || 0);
  const runningDelta = state.status === POMODORO_STATUS.RUNNING && state.startedAt != null
    ? Math.max(0, now - state.startedAt)
    : 0;
  return Math.min(duration, accumulated + runningDelta);
}

export function computeRemainingMs(state, now = Date.now()) {
  const duration = Math.max(0, Number(state.activeSessionDurationMs) || 0);
  return Math.max(0, duration - computeElapsedMs(state, now));
}

export function computeProgress(state, now = Date.now()) {
  const duration = Math.max(0, Number(state.activeSessionDurationMs) || 0);
  if (duration <= 0) return 0;
  if (state.status === POMODORO_STATUS.COMPLETED) return 1;
  return Math.min(1, Math.max(0, computeElapsedMs(state, now) / duration));
}

export function computeProgressPercent(state, now = Date.now()) {
  return Math.round(computeProgress(state, now) * 100);
}

export function computeRemainingSeconds(state, now = Date.now()) {
  return Math.max(0, Math.ceil(computeRemainingMs(state, now) / 1000));
}

export function derivePomodoroClock(state, now = Date.now()) {
  const elapsedMs = computeElapsedMs(state, now);
  const remainingMs = computeRemainingMs(state, now);
  const progress = computeProgress(state, now);
  return {
    elapsedMs,
    remainingMs,
    remainingSeconds: computeRemainingSeconds(state, now),
    progress,
    progressPercent: Math.round(progress * 100),
    isFinished: remainingMs <= 0 && (
      state.status === POMODORO_STATUS.RUNNING
      || state.status === POMODORO_STATUS.COMPLETED
    ),
  };
}

function snapshotDurationMs(state, overrides = {}) {
  if (overrides.durationMs != null) {
    return Math.max(1000, Math.floor(Number(overrides.durationMs) || 0));
  }
  const phase = overrides.phase || state.phase || POMODORO_PHASE.FOCUS;
  return getPhaseDurationMs(phase, state.settings);
}

export function startPomodoroSession(state, {
  now = Date.now(),
  associatedTaskId,
  associatedProjectId,
  durationMs,
  phase,
} = {}) {
  if (state.status === POMODORO_STATUS.RUNNING) {
    return state;
  }
  if (state.status === POMODORO_STATUS.PAUSED) {
    return resumePomodoroSession(state, { now });
  }

  const nextPhase = phase || state.phase || POMODORO_PHASE.FOCUS;
  const activeSessionDurationMs = snapshotDurationMs(state, { durationMs, phase: nextPhase });
  const taskId = associatedTaskId === undefined ? (state.associatedTaskId ?? null) : associatedTaskId;
  const projectId = associatedProjectId === undefined
    ? (state.associatedProjectId ?? null)
    : associatedProjectId;

  return {
    ...state,
    phase: nextPhase,
    status: POMODORO_STATUS.RUNNING,
    activeSessionDurationMs,
    startedAt: now,
    sessionStartedAt: now,
    accumulatedElapsedMs: 0,
    associatedTaskId: taskId || null,
    associatedProjectId: projectId || null,
    sessionId: createSessionId(now),
  };
}

export function pausePomodoroSession(state, { now = Date.now() } = {}) {
  if (state.status !== POMODORO_STATUS.RUNNING) {
    return state;
  }
  return {
    ...state,
    status: POMODORO_STATUS.PAUSED,
    accumulatedElapsedMs: computeElapsedMs(state, now),
    startedAt: null,
  };
}

export function resumePomodoroSession(state, { now = Date.now() } = {}) {
  if (state.status !== POMODORO_STATUS.PAUSED) {
    return state;
  }
  return {
    ...state,
    status: POMODORO_STATUS.RUNNING,
    startedAt: now,
  };
}

/**
 * When a running session actually reached its configured length.
 *
 * Completion can be processed late (app closed, tab throttled, device asleep), so the
 * moment is reconstructed from the run segment rather than taken from `now`.
 * Returns `now` for a paused session (completion is the user's action) and null when
 * a running session has no usable `startedAt` to reconstruct from.
 *
 * @returns {number|null}
 */
export function resolveScheduledCompletionTime(state, now = Date.now()) {
  if (state.status !== POMODORO_STATUS.RUNNING) return now;
  const startedAt = Number(state.startedAt);
  if (state.startedAt == null || !Number.isFinite(startedAt)) return null;
  const duration = Math.max(0, Number(state.activeSessionDurationMs) || 0);
  const accumulated = Math.max(0, Number(state.accumulatedElapsedMs) || 0);
  return Math.min(now, startedAt + Math.max(0, duration - accumulated));
}

function captureSessionOutcome(state, {
  now,
  outcome,
  skipped = false,
  completedAt = now,
}) {
  const elapsedMs = computeElapsedMs(state, now);
  if (!state.sessionId) return null;
  if (outcome === FOCUS_SESSION_STATUS.INTERRUPTED && elapsedMs < MIN_INTERRUPT_PERSIST_MS) {
    return null;
  }

  return {
    sessionId: state.sessionId,
    sessionType: state.phase,
    phase: state.phase,
    outcome,
    status: outcome,
    skipped: skipped || outcome === FOCUS_SESSION_STATUS.INTERRUPTED,
    completedAt,
    ...(completedAt == null ? { completionTimeKnown: false } : {}),
    startedAt: state.sessionStartedAt ?? state.startedAt ?? (completedAt == null ? null : completedAt - elapsedMs),
    elapsedMs,
    durationMs: elapsedMs,
    configuredDurationMs: state.activeSessionDurationMs,
    associatedTaskId: state.associatedTaskId ?? null,
    associatedProjectId: state.associatedProjectId ?? null,
    sessionCount: state.sessionCount,
  };
}

export function resetPomodoroSession(state, { now = Date.now() } = {}) {
  const interrupted = (state.status === POMODORO_STATUS.RUNNING || state.status === POMODORO_STATUS.PAUSED)
    ? captureSessionOutcome(state, { now, outcome: FOCUS_SESSION_STATUS.INTERRUPTED, skipped: true })
    : null;

  return createIdlePomodoroState(state.settings, {
    phase: POMODORO_PHASE.FOCUS,
    sessionCount: 0,
    associatedTaskId: null,
    associatedProjectId: null,
    lastCompletedSession: interrupted,
  });
}

function advanceAfterSession(state, {
  now,
  skipped = false,
  incrementFocusCount = true,
  autoStartOverride,
  outcome,
  completedAt = now,
} = {}) {
  const completedPhase = state.phase;
  const resolvedOutcome = outcome || (skipped
    ? FOCUS_SESSION_STATUS.INTERRUPTED
    : FOCUS_SESSION_STATUS.COMPLETED);
  const nextCount = completedPhase === POMODORO_PHASE.FOCUS
    && incrementFocusCount
    && resolvedOutcome === FOCUS_SESSION_STATUS.COMPLETED
    ? state.sessionCount + 1
    : state.sessionCount;
  const nextPhase = getNextPhase(completedPhase, state.sessionCount, state.settings);
  const shouldAutoStart = autoStartOverride ?? (
    (nextPhase === POMODORO_PHASE.FOCUS && state.settings.autoStartPomodoros)
    || (nextPhase !== POMODORO_PHASE.FOCUS && state.settings.autoStartBreaks)
  );
  const lastCompletedSession = captureSessionOutcome(state, {
    now,
    outcome: resolvedOutcome,
    skipped,
    completedAt,
  });

  const idleNext = createIdlePomodoroState(state.settings, {
    phase: nextPhase,
    sessionCount: nextCount,
    lastCompletedSession,
    associatedTaskId: nextPhase === POMODORO_PHASE.FOCUS ? state.associatedTaskId : null,
    associatedProjectId: nextPhase === POMODORO_PHASE.FOCUS ? state.associatedProjectId : null,
  });

  if (!shouldAutoStart) {
    return idleNext;
  }

  return startPomodoroSession(idleNext, {
    now,
    phase: nextPhase,
    associatedTaskId: idleNext.associatedTaskId,
    associatedProjectId: idleNext.associatedProjectId,
  });
}

export function completePomodoroSession(state, { now = Date.now() } = {}) {
  if (state.status !== POMODORO_STATUS.RUNNING && state.status !== POMODORO_STATUS.PAUSED) {
    return state;
  }
  const elapsed = computeElapsedMs(state, now);
  if (!reachedConfiguredDuration(elapsed, state.activeSessionDurationMs, COMPLETION_TOLERANCE_MS)) {
    return state;
  }
  const completedAt = resolveScheduledCompletionTime(state, now);
  const completed = {
    ...state,
    status: POMODORO_STATUS.COMPLETED,
    startedAt: null,
    accumulatedElapsedMs: elapsed,
  };
  return advanceAfterSession(completed, {
    now,
    skipped: false,
    outcome: FOCUS_SESSION_STATUS.COMPLETED,
    completedAt,
  });
}

export function skipPomodoroSession(state, { now = Date.now() } = {}) {
  if (state.status === POMODORO_STATUS.IDLE && !state.sessionId) {
    return state;
  }
  return advanceAfterSession(state, {
    now,
    skipped: true,
    incrementFocusCount: false,
    autoStartOverride: false,
    outcome: FOCUS_SESSION_STATUS.INTERRUPTED,
  });
}

export function skipPomodoroBreak(state, { now = Date.now() } = {}) {
  if (state.phase !== POMODORO_PHASE.SHORT_BREAK && state.phase !== POMODORO_PHASE.LONG_BREAK) {
    return state;
  }

  if (state.status === POMODORO_STATUS.IDLE && !state.sessionId) {
    return createIdlePomodoroState(state.settings, {
      phase: POMODORO_PHASE.FOCUS,
      sessionCount: state.sessionCount,
      lastCompletedSession: state.lastCompletedSession,
      associatedTaskId: state.associatedTaskId,
      associatedProjectId: state.associatedProjectId,
    });
  }

  return advanceAfterSession(state, {
    now,
    skipped: true,
    incrementFocusCount: false,
    autoStartOverride: false,
    outcome: FOCUS_SESSION_STATUS.INTERRUPTED,
  });
}

export function endPomodoroSession(state, { now = Date.now() } = {}) {
  const lastCompletedSession = (state.status === POMODORO_STATUS.RUNNING || state.status === POMODORO_STATUS.PAUSED)
    ? captureSessionOutcome(state, {
      now,
      outcome: FOCUS_SESSION_STATUS.INTERRUPTED,
      skipped: true,
    })
    : null;

  return createIdlePomodoroState(state.settings, {
    phase: POMODORO_PHASE.FOCUS,
    sessionCount: state.sessionCount,
    lastCompletedSession,
    associatedTaskId: null,
    associatedProjectId: null,
  });
}

export function applyPomodoroSettings(state, settingsPatch) {
  const settings = mergePomodoroSettings({ ...state.settings, ...settingsPatch });
  if (state.status === POMODORO_STATUS.RUNNING || state.status === POMODORO_STATUS.PAUSED) {
    return { ...state, settings };
  }
  return {
    ...state,
    settings,
    activeSessionDurationMs: getPhaseDurationMs(state.phase || POMODORO_PHASE.FOCUS, settings),
    accumulatedElapsedMs: 0,
    startedAt: null,
  };
}

export function reconcilePomodoroSession(state, now = Date.now()) {
  if (state.status !== POMODORO_STATUS.RUNNING) {
    return state;
  }
  if (computeElapsedMs(state, now) >= state.activeSessionDurationMs) {
    return completePomodoroSession(state, { now });
  }
  return state;
}

export function serializePomodoroState(state) {
  return {
    phase: state.phase,
    status: state.status,
    activeSessionDurationMs: state.activeSessionDurationMs,
    startedAt: state.startedAt,
    accumulatedElapsedMs: state.accumulatedElapsedMs,
    associatedTaskId: state.associatedTaskId ?? null,
    associatedProjectId: state.associatedProjectId ?? null,
    sessionId: state.sessionId ?? null,
    sessionStartedAt: state.sessionStartedAt ?? null,
    sessionCount: state.sessionCount ?? 0,
    settings: mergePomodoroSettings(state.settings),
    lastCompletedSession: state.lastCompletedSession ?? null,
  };
}

export function hydratePomodoroState(parsed, now = Date.now()) {
  if (!parsed || typeof parsed !== 'object') {
    return createIdlePomodoroState();
  }

  const settings = mergePomodoroSettings(parsed.settings);
  const hasNewModel = parsed.activeSessionDurationMs != null || parsed.status != null;

  if (hasNewModel) {
    const phase = parsed.phase || parsed.currentSessionType || POMODORO_PHASE.FOCUS;
    const status = parsed.status
      || (parsed.isRunning ? POMODORO_STATUS.RUNNING : POMODORO_STATUS.IDLE);
    const restored = {
      phase,
      status,
      activeSessionDurationMs: Math.max(
        1000,
        Math.floor(Number(parsed.activeSessionDurationMs) || getPhaseDurationMs(phase, settings)),
      ),
      startedAt: status === POMODORO_STATUS.RUNNING ? (parsed.startedAt ?? parsed.sessionStartedAt ?? null) : null,
      accumulatedElapsedMs: Math.max(0, Number(parsed.accumulatedElapsedMs) || 0),
      associatedTaskId: parsed.associatedTaskId ?? null,
      associatedProjectId: parsed.associatedProjectId ?? null,
      sessionId: parsed.sessionId || null,
      sessionStartedAt: parsed.sessionStartedAt ?? parsed.startedAt ?? null,
      sessionCount: Number(parsed.sessionCount || 0),
      settings,
      lastCompletedSession: parsed.lastCompletedSession || null,
    };
    return reconcilePomodoroSession(restored, now);
  }

  const phase = parsed.currentSessionType || POMODORO_PHASE.FOCUS;
  const durationMs = getPhaseDurationMs(phase, settings);
  const remainingSeconds = Math.max(0, Math.floor(Number(parsed.timeRemaining) || 0));
  const elapsedFromRemaining = Math.max(0, durationMs - remainingSeconds * 1000);

  if (parsed.isRunning) {
    const startedAt = parsed.sessionStartedAt ?? now;
    const restored = {
      phase,
      status: POMODORO_STATUS.RUNNING,
      activeSessionDurationMs: durationMs,
      startedAt,
      accumulatedElapsedMs: 0,
      associatedTaskId: parsed.associatedTaskId ?? null,
      associatedProjectId: parsed.associatedProjectId ?? null,
      sessionId: parsed.sessionId || createSessionId(startedAt),
      sessionStartedAt: parsed.sessionStartedAt ?? startedAt,
      sessionCount: Number(parsed.sessionCount || 0),
      settings,
      lastCompletedSession: parsed.lastCompletedSession || null,
    };
    return reconcilePomodoroSession(restored, now);
  }

  if (parsed.sessionStartedAt && elapsedFromRemaining > 0 && remainingSeconds > 0) {
    return {
      phase,
      status: POMODORO_STATUS.PAUSED,
      activeSessionDurationMs: durationMs,
      startedAt: null,
      accumulatedElapsedMs: elapsedFromRemaining,
      associatedTaskId: parsed.associatedTaskId ?? null,
      associatedProjectId: parsed.associatedProjectId ?? null,
      sessionId: parsed.sessionId || createSessionId(parsed.sessionStartedAt),
      sessionStartedAt: parsed.sessionStartedAt ?? parsed.startedAt ?? null,
      sessionCount: Number(parsed.sessionCount || 0),
      settings,
      lastCompletedSession: parsed.lastCompletedSession || null,
    };
  }

  return createIdlePomodoroState(settings, {
    phase,
    sessionCount: Number(parsed.sessionCount || 0),
    lastCompletedSession: parsed.lastCompletedSession || null,
    associatedTaskId: parsed.associatedTaskId ?? null,
    associatedProjectId: parsed.associatedProjectId ?? null,
  });
}

export function reducePomodoroState(state, action) {
  switch (action.type) {
    case 'HYDRATE':
      return hydratePomodoroState(action.payload, action.now ?? Date.now());
    case 'SET_SETTINGS':
      return applyPomodoroSettings(state, action.payload);
    case 'START':
      return startPomodoroSession(state, action);
    case 'PAUSE':
      return pausePomodoroSession(state, action);
    case 'RESUME':
      return resumePomodoroSession(state, action);
    case 'RESET':
      return resetPomodoroSession(state, action);
    case 'COMPLETE':
      return completePomodoroSession(state, action);
    case 'SKIP_SESSION':
      return skipPomodoroSession(state, action);
    case 'SKIP_BREAK':
      return skipPomodoroBreak(state, action);
    case 'END_SESSION':
      return endPomodoroSession(state, action);
    case 'RETURN_TO_FOCUS_IDLE':
      return createIdlePomodoroState(state.settings, {
        sessionCount: state.sessionCount,
        associatedTaskId: null,
        associatedProjectId: null,
      });
    default:
      return state;
  }
}
