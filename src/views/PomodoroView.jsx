import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { format } from 'date-fns';
import { HiCog, HiX } from 'react-icons/hi';
import Pomodoro from '../components/Pomodoro';
import { NumericDraftInput } from '../components/NumericDraftInput';
import { ZenDialog } from '../components/ZenDialog';
import { usePomodoro } from '../contexts/PomodoroContext';
import { useAppState } from '../state/appState';
import { useExecution } from '../contexts/ExecutionContext';
import { useExecutionActions } from '../hooks/useExecutionActions';
import { useToast } from '../contexts/ToastContext';
import { formatDisplayTime, formatDisplayTimeRange } from '../services/normalization';
import { formatBlockDuration } from '../services/calendarBlockLayout';
import { getTodayBlocks } from '../execution/adapters/executionBlockAwareness.js';
import { ExecutionBlockType } from '../execution/models/ExecutionBlock.ts';
import { isSleepBlock } from '../execution/adapters/blockSemantics.js';
import { parseIntegerDraft } from '../services/numericDraft';
import { POMODORO_STATUS } from '../services/pomodoroTimer';
import { formatFocusClock, summarizeFocusSessions } from '../services/focusSessionRecord';
import { useLocalDateKey } from '../hooks/useLocalDateKey';
import GlideSelect from '../components/GlideSelect';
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

const minutesFromSettings = (settings) => ({
  focusDuration: Math.round(settings.focusDuration / 60),
  shortBreakDuration: Math.round(settings.shortBreakDuration / 60),
  longBreakDuration: Math.round(settings.longBreakDuration / 60),
  longBreakInterval: settings.longBreakInterval,
});

const PomodoroView = () => {
  const {
    isRunning,
    status,
    currentSessionType,
    settings,
    setSettings,
    startTimer,
    pauseTimer,
    resumeTimer,
    resetTimer,
    endSession,
    skipBreak,
    quickStartFocus,
    associatedTaskId,
    lastCompletedSession,
    isPomodoroFocusMode,
    enterPomodoroFocusMode,
    exitPomodoroFocusMode,
  } = usePomodoro();
  const { state } = useAppState();
  const { show: showToast } = useToast();
  const {
    projects,
    tasks,
    timeline,
    currentTask,
    nextTask,
    blockAwareness,
    recentSessions,
  } = useExecution();
  const { startPomodoroForTask } = useExecutionActions();

  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState(() => minutesFromSettings(settings));
  const [settingsError, setSettingsError] = useState('');
  const [completeBanner, setCompleteBanner] = useState(null);
  const shownCompleteRef = useRef(null);

  const inNonExecutableWindow = Boolean(
    blockAwareness.inSleepWindow || blockAwareness.currentProtectedBlock
  );
  const activeExecutableTask = !inNonExecutableWindow && currentTask ? currentTask : null;
  const nextExecutableBlock = blockAwareness.nextBlock ?? null;
  const nextExecutableTask = nextTask ?? null;
  const protectedLabel = getProtectedStatusLabel(blockAwareness);

  const focusableTasks = useMemo(() => (
    (tasks || []).filter((task) => !task.completed && task.status !== 'completed' && !task.archived)
  ), [tasks]);

  useEffect(() => {
    if (associatedTaskId) {
      setSelectedTaskId(associatedTaskId);
    }
  }, [associatedTaskId]);

  const selectedTask = useMemo(
    () => focusableTasks.find((task) => task.id === selectedTaskId) || null,
    [focusableTasks, selectedTaskId],
  );

  const headerTask = currentSessionType === 'focus' && associatedTaskId
    ? (focusableTasks.find((task) => task.id === associatedTaskId) || null)
    : null;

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

  const todayKey = useLocalDateKey();
  const todayPlanMetrics = useMemo(() => {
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

  const todayFocus = useMemo(
    () => summarizeFocusSessions(
      recentSessions,
      new Date(`${todayKey}T12:00:00`),
      lastCompletedSession,
    ),
    [recentSessions, todayKey, lastCompletedSession],
  );

  useEffect(() => {
    const outcome = lastCompletedSession;
    if (!outcome?.sessionId) return;
    if (outcome.outcome !== 'completed' || outcome.skipped) return;
    if ((outcome.phase || outcome.sessionType) !== 'focus') return;
    if (shownCompleteRef.current === outcome.sessionId) return;
    shownCompleteRef.current = outcome.sessionId;
    setCompleteBanner(outcome);
    const timeoutId = window.setTimeout(() => setCompleteBanner(null), 6400);
    return () => window.clearTimeout(timeoutId);
  }, [lastCompletedSession]);

  const handleStartFocus = async () => {
    if (currentSessionType !== 'focus') {
      startTimer();
      showToast(currentSessionType === 'longBreak' ? 'Long break started' : 'Short break started', {
        soundEvent: 'timer_start',
        duration: 1500,
      });
      return;
    }

    const task = selectedTaskId
      ? focusableTasks.find((item) => item.id === selectedTaskId) || null
      : null;

    if (task) {
      await startPomodoroForTask(task);
      showToast(`Focus started: ${task.title}`, { soundEvent: 'timer_start', duration: 1800 });
      return;
    }

    startTimer({ associatedTaskId: null, associatedProjectId: null });
    showToast('Focus started', { soundEvent: 'timer_start', duration: 1500 });
    setCompleteBanner(null);
  };

  const handleStartEarly = async () => {
    if (!nextExecutableTask) return;
    setSelectedTaskId(nextExecutableTask.id);
    await startPomodoroForTask(nextExecutableTask);
    showToast(`Focus started: ${nextExecutableTask.title}`, { soundEvent: 'timer_start', duration: 1800 });
  };

  const handleFinishSession = () => {
    endSession();
    showToast('Session ended', { sound: false, duration: 1600 });
  };

  const openSettings = () => {
    setSettingsDraft(minutesFromSettings(settings));
    setSettingsError('');
    setSettingsOpen(true);
  };

  const saveSettings = () => {
    const focus = parseIntegerDraft(settingsDraft.focusDuration, { min: 5, max: 90 });
    const shortBreak = parseIntegerDraft(settingsDraft.shortBreakDuration, { min: 1, max: 30 });
    const longBreak = parseIntegerDraft(settingsDraft.longBreakDuration, { min: 5, max: 60 });
    const interval = parseIntegerDraft(settingsDraft.longBreakInterval, { min: 2, max: 8 });
    if (!focus.ok || !shortBreak.ok || !longBreak.ok || !interval.ok) {
      setSettingsError('Enter valid durations before saving.');
      return;
    }
    setSettings({
      focusDuration: focus.value * 60,
      shortBreakDuration: shortBreak.value * 60,
      longBreakDuration: longBreak.value * 60,
      longBreakInterval: interval.value,
    });
    setSettingsOpen(false);
    showToast(
      status === POMODORO_STATUS.RUNNING || status === POMODORO_STATUS.PAUSED
        ? 'Defaults saved. The current session is unchanged.'
        : 'Pomodoro settings saved',
      { sound: false, duration: 1800 },
    );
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

  const isPausedMidSession = status === POMODORO_STATUS.PAUSED;
  const showResume = isPausedMidSession;
  const showStart = !isRunning && !isPausedMidSession;
  const sessionLocked = isRunning || isPausedMidSession;
  const isBreak = currentSessionType !== 'focus';

  const todayDateLabel = useMemo(() => {
    const [year, month, day] = todayKey.split('-').map(Number);
    return format(new Date(year, month - 1, day), 'EEEE, MMMM d');
  }, [todayKey]);

  const bannerMinutes = completeBanner
    ? formatFocusClock(Math.max(0, Math.round((completeBanner.elapsedMs || 0) / 60000)))
    : null;

  const nextFocusLine = nextExecutableTask
    ? `${nextExecutableTask.title}${nextStartLabel ? ` · ${nextStartLabel}` : ''}`
    : null;

  const taskMetaParts = [
    currentContextLabel,
    currentSchedule,
    blockDurationLabel,
  ].filter(Boolean);

  useEffect(() => {
    return () => exitPomodoroFocusMode();
  }, [exitPomodoroFocusMode]);

  useEffect(() => {
    if (!isPomodoroFocusMode) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        exitPomodoroFocusMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPomodoroFocusMode, exitPomodoroFocusMode]);

  const timerSurface = (
    <Pomodoro
      variant="workspace"
      showTaskTitle
      showControls={false}
      showFooter={false}
      showModeIndicator={false}
      currentTaskTitle={headerTask?.title}
    />
  );

  const essentialControls = (
    <div className="pomodoro-actions__toolbar">
      {showStart && (
        <button
          className="pomodoro-actions__btn pomodoro-actions__btn--primary"
          type="button"
          onClick={handleStartFocus}
        >
          Start
        </button>
      )}
      {isRunning && (
        <button
          className="pomodoro-actions__btn pomodoro-actions__btn--primary"
          type="button"
          onClick={pauseTimer}
        >
          Pause
        </button>
      )}
      {showResume && (
        <button
          className="pomodoro-actions__btn pomodoro-actions__btn--primary"
          type="button"
          onClick={resumeTimer}
        >
          Resume
        </button>
      )}
      {isBreak && (isRunning || isPausedMidSession || showStart) && (
        <button
          className="pomodoro-actions__btn pomodoro-actions__btn--secondary"
          type="button"
          onClick={skipBreak}
        >
          Skip Break
        </button>
      )}
    </div>
  );

  return (
    <div className="pomodoro-page page-shell" aria-hidden={isPomodoroFocusMode || undefined}>
      <header className="pomodoro-page__header page-header--sticky">
        <div className="pomodoro-page__header-main">
          <h1 className="pomodoro-page__title">Focus</h1>
          <p className="pomodoro-page__date">{todayDateLabel}</p>
        </div>
        <div className="pomodoro-page__header-actions">
          <button
            type="button"
            className="pomodoro-page__text-btn"
            onClick={() => enterPomodoroFocusMode()}
          >
            Focus mode
          </button>
          <button
            type="button"
            className="pomodoro-page__settings"
            onClick={openSettings}
            data-coachmark="pomodoro-settings"
          >
            <HiCog aria-hidden="true" />
            Settings
          </button>
        </div>
      </header>

      <div className="pomodoro-page__grid">
        <section className="pomodoro-page__primary">
          <div className="pomodoro-workspace">
            {inNonExecutableWindow && (
              <p className="pomodoro-workspace__notice">
                {protectedLabel}
                {nextFocusLine ? ` · next focus ${nextFocusLine}` : ''}
              </p>
            )}

            {completeBanner && (
              <div className="pomodoro-complete" role="status">
                <p className="pomodoro-complete__title">Focus session complete</p>
                <p className="pomodoro-complete__time">{bannerMinutes} focused</p>
                <p className="pomodoro-complete__today">
                  {todayFocus.completedToday} focus session{todayFocus.completedToday === 1 ? '' : 's'} today
                  {' · '}
                  {formatFocusClock(todayFocus.focusedMinutesToday)} focused today
                </p>
              </div>
            )}

            {!isPomodoroFocusMode && (
              <div className="pomodoro-timer-stage">
                {timerSurface}
              </div>
            )}

            <div className="pomodoro-focus-on">
              <label className="pomodoro-focus-on__label" htmlFor="pomodoro-task-select">
                Focus on
              </label>
              <GlideSelect
                id="pomodoro-task-select"
                className="pomodoro-focus-on__select"
                fullWidth
                ariaLabel="Focus on"
                value={selectedTaskId}
                disabled={sessionLocked}
                options={[
                  { value: '', label: 'No task' },
                  ...focusableTasks.map((task) => ({
                    value: task.id,
                    label: task.title,
                  })),
                ]}
                onChange={(next) => setSelectedTaskId(next)}
                rememberPosition
              />
            </div>

            <div className="pomodoro-actions" data-coachmark="pomodoro-controls">
              <div className="pomodoro-actions__toolbar">
                {showStart && (
                  <button
                    className="pomodoro-actions__btn pomodoro-actions__btn--primary"
                    type="button"
                    onClick={handleStartFocus}
                  >
                    Start
                  </button>
                )}
                {isRunning && (
                  <button
                    className="pomodoro-actions__btn pomodoro-actions__btn--primary"
                    type="button"
                    onClick={pauseTimer}
                  >
                    Pause
                  </button>
                )}
                {showResume && (
                  <button
                    className="pomodoro-actions__btn pomodoro-actions__btn--primary"
                    type="button"
                    onClick={resumeTimer}
                  >
                    Resume
                  </button>
                )}
                {isBreak && (
                  <button
                    className="pomodoro-actions__btn pomodoro-actions__btn--secondary"
                    type="button"
                    onClick={skipBreak}
                  >
                    Skip Break
                  </button>
                )}
                {!isBreak && (isRunning || showResume) && (
                  <button
                    className="pomodoro-actions__btn pomodoro-actions__btn--secondary"
                    type="button"
                    onClick={handleFinishSession}
                  >
                    Finish
                  </button>
                )}
                {showStart && currentSessionType === 'focus' && (
                  <button
                    type="button"
                    className="pomodoro-actions__btn pomodoro-actions__btn--secondary"
                    onClick={() => {
                      showToast('5-minute sprint', { soundEvent: 'timer_start', duration: 1500 });
                      quickStartFocus(5 * 60, { associatedTaskId: selectedTaskId || null });
                    }}
                  >
                    5 min
                  </button>
                )}
                {showStart && nextExecutableTask && !inNonExecutableWindow && (
                  <button
                    className="pomodoro-actions__btn pomodoro-actions__btn--secondary"
                    type="button"
                    onClick={handleStartEarly}
                  >
                    Next task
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
              <span className="pomodoro-panel__heading">Today’s focus</span>
              <div className="pomodoro-panel__metrics">
                <div className="pomodoro-panel__metric">
                  <span className="pomodoro-panel__metric-value">{todayFocus.completedToday}</span>
                  <span className="pomodoro-panel__metric-label">
                    focus session{todayFocus.completedToday === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="pomodoro-panel__metric">
                  <span className="pomodoro-panel__metric-value">{formatFocusClock(todayFocus.focusedMinutesToday)}</span>
                  <span className="pomodoro-panel__metric-label">focused</span>
                </div>
              </div>
              {todayFocus.completedToday > 0 && (
                <p className="pomodoro-panel__stat pomodoro-panel__stat--muted">
                  {todayFocus.linkedToday} linked · {todayFocus.standaloneToday} standalone
                </p>
              )}
            </div>

            <div className="pomodoro-panel__block">
              <span className="pomodoro-panel__heading">Today’s plan</span>
              {todayPlanMetrics.planned === 0 ? (
                <p className="pomodoro-panel__empty">No scheduled tasks for today.</p>
              ) : (
                <ul className="pomodoro-panel__stats">
                  <li className="pomodoro-panel__stat">
                    <span className="pomodoro-panel__stat-dot pomodoro-panel__stat-dot--done" />
                    {todayPlanMetrics.completed} of {todayPlanMetrics.planned} scheduled tasks done
                  </li>
                  {activeExecutableTask && (
                    <li className="pomodoro-panel__stat pomodoro-panel__stat--active">
                      <span className="pomodoro-panel__stat-dot pomodoro-panel__stat-dot--current" />
                      Current task
                    </li>
                  )}
                  {todayPlanMetrics.remaining > 0 && (
                    <li className="pomodoro-panel__stat">
                      <span className="pomodoro-panel__stat-dot pomodoro-panel__stat-dot--pending" />
                      {todayPlanMetrics.remaining} remaining
                    </li>
                  )}
                </ul>
              )}
            </div>

            <div className="pomodoro-panel__block">
              <ContextRow
                label="This session"
                title={headerTask?.title || (sessionLocked || isBreak ? 'Standalone' : (selectedTask?.title || 'Standalone'))}
                meta={headerTask ? taskMetaParts.join(' · ') || null : null}
                active={Boolean(headerTask)}
              />

              {nextExecutableTask && nextExecutableBlock?.taskId !== associatedTaskId && (
                <ContextRow
                  label="Next"
                  title={nextExecutableTask.title}
                  meta={nextSchedule ?? nextStartLabel}
                />
              )}
            </div>
          </div>
        </aside>
      </div>

      <ZenDialog
        open={settingsOpen}
        title="Pomodoro settings"
        message={
          status === POMODORO_STATUS.RUNNING || status === POMODORO_STATUS.PAUSED
            ? 'These defaults apply to the next session. The timer already running stays at its original length.'
            : 'Choose default lengths for future focus sessions and breaks.'
        }
        onClose={() => setSettingsOpen(false)}
        actions={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setSettingsOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={saveSettings}>
              Save
            </button>
          </>
        )}
      >
        <div className="pomodoro-settings-form">
          <label className="pomodoro-settings-form__label">
            Focus duration
            <NumericDraftInput
              className="input"
              min={5}
              max={90}
              restoreOnEmpty={false}
              value={settingsDraft.focusDuration}
              onDraftChange={(next) => setSettingsDraft((prev) => ({ ...prev, focusDuration: next }))}
              onCommit={(value) => setSettingsDraft((prev) => ({ ...prev, focusDuration: value ?? '' }))}
            />
            <span className="pomodoro-settings-form__hint">minutes</span>
          </label>
          <label className="pomodoro-settings-form__label">
            Short break
            <NumericDraftInput
              className="input"
              min={1}
              max={30}
              restoreOnEmpty={false}
              value={settingsDraft.shortBreakDuration}
              onDraftChange={(next) => setSettingsDraft((prev) => ({ ...prev, shortBreakDuration: next }))}
              onCommit={(value) => setSettingsDraft((prev) => ({ ...prev, shortBreakDuration: value ?? '' }))}
            />
            <span className="pomodoro-settings-form__hint">minutes</span>
          </label>
          <label className="pomodoro-settings-form__label">
            Long break
            <NumericDraftInput
              className="input"
              min={5}
              max={60}
              restoreOnEmpty={false}
              value={settingsDraft.longBreakDuration}
              onDraftChange={(next) => setSettingsDraft((prev) => ({ ...prev, longBreakDuration: next }))}
              onCommit={(value) => setSettingsDraft((prev) => ({ ...prev, longBreakDuration: value ?? '' }))}
            />
            <span className="pomodoro-settings-form__hint">minutes</span>
          </label>
          <label className="pomodoro-settings-form__label">
            Long break interval
            <NumericDraftInput
              className="input"
              min={2}
              max={8}
              restoreOnEmpty={false}
              value={settingsDraft.longBreakInterval}
              onDraftChange={(next) => setSettingsDraft((prev) => ({ ...prev, longBreakInterval: next }))}
              onCommit={(value) => setSettingsDraft((prev) => ({ ...prev, longBreakInterval: value ?? '' }))}
            />
            <span className="pomodoro-settings-form__hint">focus sessions</span>
          </label>
          {settingsError && <p className="pomodoro-settings-form__error">{settingsError}</p>}
        </div>
      </ZenDialog>

      {isPomodoroFocusMode && createPortal(
        <div
          className="pomodoro-immersion"
          role="dialog"
          aria-modal="true"
          aria-label="Pomodoro focus mode"
        >
          <button
            type="button"
            className="pomodoro-immersion__exit"
            onClick={exitPomodoroFocusMode}
            autoFocus
            aria-label="Exit focus mode"
          >
            <HiX aria-hidden="true" />
            Exit
          </button>
          <div className="pomodoro-immersion__surface">
            {completeBanner && (
              <div className="pomodoro-complete pomodoro-complete--immersion" role="status">
                <p className="pomodoro-complete__title">Focus session complete</p>
                <p className="pomodoro-complete__time">{bannerMinutes} focused</p>
              </div>
            )}
            <Pomodoro
              variant="workspace"
              showTaskTitle
              showControls={false}
              showFooter={false}
              showModeIndicator={false}
              currentTaskTitle={headerTask?.title}
            />
            <div className="pomodoro-immersion__controls">
              {essentialControls}
            </div>
            <p className="pomodoro-immersion__hint">Press Escape to exit</p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};

export default PomodoroView;
