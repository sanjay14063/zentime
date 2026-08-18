import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { format } from 'date-fns';
import { getAdaptivePomodoroLength } from '../services/energyAwareness';
import Pomodoro from '../components/Pomodoro';
import { usePomodoro } from '../contexts/PomodoroContext';
import { useAppState } from '../state/appState';
import { useExecution } from '../contexts/ExecutionContext';
import { useExecutionActions } from '../hooks/useExecutionActions';
import { useToast } from '../contexts/ToastContext';
import { formatDisplayTime, formatDisplayTimeRange } from '../services/normalization';
import { formatBlockDuration } from '../services/calendarBlockLayout';
import { getTodayBlocks } from '../execution/adapters/executionBlockAwareness.js';
import { ExecutionBlockType } from '../execution/models/ExecutionBlock.ts';
import { toLocalDateKey } from '../services/dayPlanner';
import { isSleepBlock } from '../execution/adapters/blockSemantics.js';
import './PomodoroView.css';

function resolveProjectLabel(task, projects) {
  if (!task?.projectId || !(projects instanceof Map)) return null;
  return projects.get(task.projectId)?.name ?? null;
}

function formatBlockSchedule(block) {
  if (!block || block.startMinutes == null || block.endMinutes == null) return null;
  return formatDisplayTimeRange(block.startMinutes, block.endMinutes);
}

function getProtectedStatusLabel(blockAwareness) {
  if (blockAwareness.inSleepWindow) return 'Sleep';
  const block = blockAwareness.currentProtectedBlock;
  if (!block) return 'Recovery';
  if (isSleepBlock(block)) return 'Sleep';
  const title = String(block.title ?? block.name ?? '').trim();
  if (title) return title;
  const category = String(block.category ?? '').toLowerCase();
  if (category === 'lunch') return 'Lunch';
  if (category === 'morning_buffer') return 'Morning routine';
  if (category === 'wind_down') return 'Wind down';
  return 'Break';
}

function ContextRow({ label, title, meta, active = false }) {
  if (!title) return null;
  return (
    <div className={`pomodoro-context-row${active ? ' pomodoro-context-row--active' : ''}`}>
      <span className="pomodoro-context-row__label">{label}</span>
      <div className="pomodoro-context-row__body">
        <span className="pomodoro-context-row__title">{title}</span>
        {meta && <span className="pomodoro-context-row__meta">{meta}</span>}
      </div>
    </div>
  );
}

const PomodoroView = () => {
  const {
    isRunning,
    currentSessionType,
    timeRemaining,
    sessionCount,
    sessionStartedAt,
    settings,
    setSettings,
    startTimer,
    pauseTimer,
    resetTimer,
    endSession,
    returnToFocusIdle,
    quickStartFocus,
  } = usePomodoro();
  const { state } = useAppState();
  const { show: showToast } = useToast();
  const {
    projects,
    tasks,
    timeline,
    currentEnergy,
    currentTask,
    nextTask,
    blockAwareness,
    recentSessions,
  } = useExecution();
  const { startPomodoroForTask } = useExecutionActions();

  const [selectedTask, setSelectedTask] = useState(null);
  const didNormalizeSessionRef = useRef(false);

  const inNonExecutableWindow = Boolean(
    blockAwareness.inSleepWindow || blockAwareness.currentProtectedBlock
  );
  const activeExecutableTask = !inNonExecutableWindow && currentTask ? currentTask : null;
  const nextExecutableBlock = blockAwareness.nextBlock ?? null;
  const nextExecutableTask = nextTask ?? null;
  const protectedLabel = getProtectedStatusLabel(blockAwareness);

  const timerTask = useMemo(() => {
    if (isRunning) {
      return state.activeTask || selectedTask || activeExecutableTask;
    }
    return selectedTask || activeExecutableTask;
  }, [isRunning, state.activeTask, selectedTask, activeExecutableTask]);

  const focusingTaskId = activeExecutableTask?.id
    ?? (isRunning ? timerTask?.id : null)
    ?? null;

  const headerTask = activeExecutableTask || (isRunning && timerTask ? timerTask : null);
  const headerBlock = useMemo(() => {
    if (!headerTask) return null;
    if (blockAwareness.currentBlock?.taskId === headerTask.id) {
      return blockAwareness.currentBlock;
    }
    if (nextExecutableBlock?.taskId === headerTask.id) {
      return nextExecutableBlock;
    }
    return null;
  }, [headerTask, blockAwareness.currentBlock, nextExecutableBlock]);

  const todayKey = toLocalDateKey(new Date());
  const todayMetrics = useMemo(() => {
    const plannedIds = new Set(
      getTodayBlocks(timeline, todayKey)
        .filter((block) => block.type === ExecutionBlockType.TASK && block.taskId)
        .map((block) => block.taskId)
    );

    let completed = 0;
    for (const id of plannedIds) {
      const task = tasks.find((item) => item.id === id);
      const liveComplete = state.executionState[id]?.status === 'completed';
      const dbComplete = task?.completed || task?.status === 'completed';
      if (liveComplete || dbComplete) completed += 1;
    }

    return {
      planned: plannedIds.size,
      completed,
      remaining: Math.max(0, plannedIds.size - completed),
    };
  }, [timeline, todayKey, tasks, state.executionState]);

  useEffect(() => {
    if (didNormalizeSessionRef.current) return;
    didNormalizeSessionRef.current = true;
    if (!isRunning && currentSessionType !== 'focus') {
      returnToFocusIdle();
    }
  }, [isRunning, currentSessionType, returnToFocusIdle]);

  // Clear stale paused state when timer was synced back to full duration
  useEffect(() => {
    if (
      !isRunning
      && sessionStartedAt
      && currentSessionType === 'focus'
      && timeRemaining >= settings.focusDuration
    ) {
      returnToFocusIdle();
    }
  }, [isRunning, sessionStartedAt, currentSessionType, timeRemaining, settings.focusDuration, returnToFocusIdle]);

  useEffect(() => {
    if (isRunning && state.activeTask) {
      setSelectedTask(state.activeTask);
      return;
    }
    if (activeExecutableTask) {
      setSelectedTask(activeExecutableTask);
      return;
    }
    if (!isRunning) {
      setSelectedTask(null);
    }
  }, [activeExecutableTask, isRunning, state.activeTask]);

  const adaptiveLength = useMemo(() => {
    if (!timerTask) return Math.round(settings.focusDuration / 60);
    const recentTaskSessions = recentSessions?.filter((s) => s.taskId === timerTask.id) || [];
    return getAdaptivePomodoroLength(timerTask, currentEnergy, recentTaskSessions);
  }, [timerTask, recentSessions, currentEnergy, settings.focusDuration]);

  const pomodoroSettings = useMemo(() => ({
    workDuration: adaptiveLength,
    shortBreakDuration: Math.round(settings.shortBreakDuration / 60),
    longBreakDuration: Math.round(settings.longBreakDuration / 60),
    longBreakInterval: settings.longBreakInterval,
    autoStartBreaks: settings.autoStartBreaks,
    autoStartPomodoros: settings.autoStartPomodoros,
    soundEnabled: settings.soundEnabled,
  }), [adaptiveLength, settings]);

  useEffect(() => {
    if (!timerTask || currentSessionType !== 'focus') return;
    const shouldSync = !isRunning || currentSessionType === 'focus';
    setSettings({
      focusDuration: adaptiveLength * 60,
      shortBreakDuration: settings.shortBreakDuration,
      longBreakDuration: settings.longBreakDuration,
      longBreakInterval: settings.longBreakInterval,
      autoStartBreaks: settings.autoStartBreaks,
      autoStartPomodoros: settings.autoStartPomodoros,
      soundEnabled: settings.soundEnabled,
    }, { syncTimeRemaining: shouldSync && !isRunning });
  }, [adaptiveLength, timerTask, isRunning, currentSessionType, setSettings, settings]);

  const handleStartFocus = async () => {
    if (inNonExecutableWindow) {
      showToast('Timer started', { soundEvent: 'timer_start', duration: 1500 });
      startTimer();
      return;
    }

    const task = timerTask || activeExecutableTask;
    if (!task) {
      showToast('Focus started', { soundEvent: 'timer_start', duration: 1500 });
      startTimer();
      return;
    }

    await startPomodoroForTask(task);
    setSelectedTask(task);
    startTimer();
    showToast(`Focus started: ${task.title}`, { soundEvent: 'timer_start', duration: 1800 });
  };

  const handleStartEarly = async () => {
    if (!nextExecutableTask || inNonExecutableWindow) return;
    await startPomodoroForTask(nextExecutableTask);
    setSelectedTask(nextExecutableTask);
    startTimer();
    showToast(`Focus started: ${nextExecutableTask.title}`, { soundEvent: 'timer_start', duration: 1800 });
  };

  const handleFinishSession = () => {
    endSession();
    showToast('Session ended', { sound: false, duration: 1600 });
  };

  const currentSchedule = formatBlockSchedule(headerBlock);
  const nextSchedule = formatBlockSchedule(nextExecutableBlock);
  const currentContextLabel = headerTask ? resolveProjectLabel(headerTask, projects) : null;
  const nextStartLabel = nextExecutableBlock?.startMinutes != null
    ? formatDisplayTime(nextExecutableBlock.startMinutes)
    : null;

  const blockDurationLabel = headerBlock
    ? formatBlockDuration(headerBlock.endMinutes - headerBlock.startMinutes)
    : null;

  const totalSessionSeconds = currentSessionType === 'focus'
    ? settings.focusDuration
    : currentSessionType === 'shortBreak'
      ? settings.shortBreakDuration
      : settings.longBreakDuration;
  const sessionProgress = totalSessionSeconds > 0
    ? Math.round(((totalSessionSeconds - timeRemaining) / totalSessionSeconds) * 100)
    : 0;

  const sessionModeLabel = currentSessionType === 'focus'
    ? 'Focus'
    : currentSessionType === 'shortBreak'
      ? 'Short break'
      : 'Long break';

  const sessionLengthLabel = `${Math.round(totalSessionSeconds / 60)} min`;

  const isPausedMidSession = !isRunning
    && sessionStartedAt != null
    && timeRemaining > 0
    && timeRemaining < totalSessionSeconds;

  const showResume = isPausedMidSession;
  const showStart = !isRunning && !isPausedMidSession;
  const startButtonLabel = inNonExecutableWindow || !(timerTask || activeExecutableTask)
    ? 'Start Timer'
    : 'Start Focus';

  const showIdleState = !inNonExecutableWindow && !activeExecutableTask && !isRunning;
  const showEmptyDay = todayMetrics.planned === 0 && !nextExecutableTask && !activeExecutableTask;

  const nextFocusLine = nextExecutableTask
    ? `${nextExecutableTask.title}${nextStartLabel ? ` · ${nextStartLabel}` : ''}`
    : null;

  const taskMetaParts = [
    currentContextLabel,
    currentSchedule,
    blockDurationLabel,
  ].filter(Boolean);

  return (
    <motion.div
      className="pomodoro-page page-shell"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      <header className="pomodoro-page__header">
        <span className="pomodoro-page__eyebrow">Execution</span>
        <h1 className="pomodoro-page__title">Focus</h1>
        <p className="pomodoro-page__date">{format(new Date(), 'EEEE, MMMM d')}</p>
      </header>

      <div className="pomodoro-page__grid">
        <section className="pomodoro-page__primary">
          <div className="pomodoro-workspace">
            {inNonExecutableWindow ? (
              <div className="pomodoro-workspace__hero pomodoro-workspace__hero--muted">
                <span className="pomodoro-workspace__hero-label">{protectedLabel}</span>
                {nextFocusLine && (
                  <p className="pomodoro-workspace__hero-meta">
                    Next focus · {nextFocusLine}
                  </p>
                )}
              </div>
            ) : headerTask && currentSessionType === 'focus' ? (
              <div className="pomodoro-workspace__hero">
                <span className="pomodoro-workspace__hero-label">Current task</span>
                <h2 className="pomodoro-workspace__hero-title">{headerTask.title}</h2>
                {taskMetaParts.length > 0 && (
                  <p className="pomodoro-workspace__hero-meta">{taskMetaParts.join(' · ')}</p>
                )}
              </div>
            ) : showIdleState ? (
              <div className="pomodoro-workspace__hero pomodoro-workspace__hero--muted">
                <span className="pomodoro-workspace__hero-label">No task scheduled right now</span>
                {nextFocusLine && (
                  <p className="pomodoro-workspace__hero-meta">Up next · {nextFocusLine}</p>
                )}
              </div>
            ) : showEmptyDay ? (
              <div className="pomodoro-workspace__hero pomodoro-workspace__hero--muted">
                <span className="pomodoro-workspace__hero-label">No focus task scheduled</span>
                <p className="pomodoro-workspace__hero-meta">
                  Add a task or wait for your next scheduled block.
                </p>
              </div>
            ) : null}

            <div className="pomodoro-timer-stage">
              <Pomodoro
                settings={pomodoroSettings}
                variant="workspace"
                showTaskTitle={false}
                showControls={false}
                showFooter={false}
                showModeIndicator={false}
                currentTaskTitle={timerTask?.title}
              />
              <div className="pomodoro-timer-stage__footer">
                <span className={`pomodoro-timer-stage__badge pomodoro-timer-stage__badge--${currentSessionType}`}>
                  {sessionModeLabel}
                </span>
                {isRunning && <span className="pomodoro-timer-stage__status">Running</span>}
                {!isRunning && isPausedMidSession && (
                  <span className="pomodoro-timer-stage__status">Paused</span>
                )}
              </div>
            </div>

            <div className="pomodoro-actions">
              <div className="pomodoro-actions__toolbar">
                {showStart && (
                  <button
                    className="pomodoro-actions__btn pomodoro-actions__btn--primary"
                    type="button"
                    onClick={handleStartFocus}
                  >
                    {startButtonLabel}
                  </button>
                )}
                {isRunning && (
                  <>
                    <button
                      className="pomodoro-actions__btn pomodoro-actions__btn--primary"
                      type="button"
                      onClick={pauseTimer}
                    >
                      Pause
                    </button>
                    <button
                      className="pomodoro-actions__btn pomodoro-actions__btn--secondary"
                      type="button"
                      onClick={handleFinishSession}
                    >
                      Finish session
                    </button>
                  </>
                )}
                {showResume && (
                  <>
                    <button
                      className="pomodoro-actions__btn pomodoro-actions__btn--primary"
                      type="button"
                      onClick={() => {
                        showToast('Focus resumed', { soundEvent: 'timer_start', duration: 1400 });
                        startTimer();
                      }}
                    >
                      Resume
                    </button>
                    <button
                      className="pomodoro-actions__btn pomodoro-actions__btn--secondary"
                      type="button"
                      onClick={handleFinishSession}
                    >
                      Finish session
                    </button>
                  </>
                )}
                {showIdleState && nextExecutableTask && !inNonExecutableWindow && (
                  <button
                    className="pomodoro-actions__btn pomodoro-actions__btn--secondary"
                    type="button"
                    onClick={handleStartEarly}
                  >
                    Start early
                  </button>
                )}
                {!isRunning && currentSessionType === 'focus' && timeRemaining === totalSessionSeconds && (
                  <button
                    type="button"
                    className="pomodoro-actions__btn pomodoro-actions__btn--secondary"
                    onClick={() => {
                      showToast('5-minute sprint', { soundEvent: 'timer_start', duration: 1500 });
                      quickStartFocus(5 * 60);
                    }}
                  >
                    5 min sprint
                  </button>
                )}
                <button
                  type="button"
                  className="pomodoro-actions__btn pomodoro-actions__btn--secondary"
                  onClick={resetTimer}
                >
                  Reset
                </button>
              </div>
            </div>
          </div>
        </section>

        <aside className="pomodoro-page__secondary">
          <div className="pomodoro-panel">
            <div className="pomodoro-panel__block">
              <span className="pomodoro-panel__heading">Today</span>
              <ul className="pomodoro-panel__stats">
                <li className="pomodoro-panel__stat">
                  <span className="pomodoro-panel__stat-dot pomodoro-panel__stat-dot--done" />
                  {todayMetrics.completed} completed
                </li>
                {activeExecutableTask && (
                  <li className="pomodoro-panel__stat pomodoro-panel__stat--active">
                    <span className="pomodoro-panel__stat-dot pomodoro-panel__stat-dot--current" />
                    Current task
                  </li>
                )}
                {todayMetrics.remaining > 0 && (
                  <li className="pomodoro-panel__stat">
                    <span className="pomodoro-panel__stat-dot pomodoro-panel__stat-dot--pending" />
                    {todayMetrics.remaining} remaining
                  </li>
                )}
              </ul>
            </div>

            <div className="pomodoro-panel__block">
              <ContextRow
                label="Current"
                title={activeExecutableTask?.title ?? (inNonExecutableWindow ? protectedLabel : '—')}
                meta={activeExecutableTask ? (currentSchedule ?? blockDurationLabel) : null}
                active={Boolean(activeExecutableTask)}
              />

              {nextExecutableTask && nextExecutableBlock?.taskId !== focusingTaskId && (
                <ContextRow
                  label="Next"
                  title={nextExecutableTask.title}
                  meta={nextSchedule ?? nextStartLabel}
                />
              )}
            </div>

            <div className="pomodoro-panel__block">
              <span className="pomodoro-panel__heading">Session</span>
              <div className="pomodoro-panel__session">
                <div className="pomodoro-panel__session-row">
                  <span className="pomodoro-panel__session-mode">{sessionModeLabel}</span>
                  <span className="pomodoro-panel__session-length">{sessionLengthLabel}</span>
                </div>
                <div className="pomodoro-panel__progress">
                  <div
                    className="pomodoro-panel__progress-fill"
                    style={{ width: `${sessionProgress}%` }}
                  />
                </div>
                <span className="pomodoro-panel__session-meta">
                  Session {sessionCount + (isRunning ? 1 : 0)} · {sessionProgress}% complete
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </motion.div>
  );
};

export default PomodoroView;
