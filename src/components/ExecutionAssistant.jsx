import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { HiX } from 'react-icons/hi';
import { useAppState } from '../state/appState';
import { useExecution } from '../contexts/ExecutionContext';
import { useExecutionActions } from '../hooks/useExecutionActions';
import { usePomodoro } from '../contexts/PomodoroContext';
import { resolveAssistantPrompt, blockDurationMinutes } from '../services/executionAssistantEngine';
import {
  dismissAssistantPrompt,
  snoozeAssistantPrompt,
  isAssistantAway,
} from '../services/executionAssistantStorage';
import './ExecutionAssistant.css';

/**
 * Proactive execution assistant — start/upcoming/late reminders.
 */
export default function ExecutionAssistant() {
  const navigate = useNavigate();
  const { state } = useAppState();
  const { blockAwareness, getTaskById, currentTask, nextTask } = useExecution();
  const {
    startFocusSession,
    startPomodoroForTaskAndOpen,
    skipActiveTask,
  } = useExecutionActions();
  const { isRunning, currentSessionType } = usePomodoro();

  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const interruptible = useMemo(() => {
    if (state.assistantAway || isAssistantAway()) return false;
    if (state.session?.focusOverlayOpen) return false;
    if (isRunning && (currentSessionType === 'focus' || currentSessionType === 'shortBreak' || currentSessionType === 'longBreak')) {
      return false;
    }
    if (state.session?.phase === 'working' || state.session?.phase === 'paused') {
      return false;
    }
    return true;
  }, [state.assistantAway, state.session?.focusOverlayOpen, state.session?.phase, isRunning, currentSessionType]);

  const prompt = useMemo(() => resolveAssistantPrompt({
    currentBlock: blockAwareness?.currentBlock,
    nextBlock: blockAwareness?.nextBlock,
    nowMinutes: blockAwareness?.nowMinutes ?? 0,
    executionState: state.executionState,
    currentTaskId: state.currentTaskId,
    interruptible,
  }), [blockAwareness, state.executionState, state.currentTaskId, interruptible, tick]);

  const task = prompt?.block?.taskId ? getTaskById(prompt.block.taskId) : null;
  const estimatedMinutes = task?.estimatedDuration ?? blockDurationMinutes(prompt?.block);

  if (!prompt || !task) return null;

  const handleDismiss = () => {
    dismissAssistantPrompt(prompt.blockKey);
    setTick(Date.now());
  };

  const handleSnooze = (minutes = 10) => {
    snoozeAssistantPrompt(prompt.blockKey, minutes);
    setTick(Date.now());
  };

  const handleStartFocus = async () => {
    dismissAssistantPrompt(prompt.blockKey);
    await startFocusSession(task, prompt.block);
  };

  const handleStartPomodoro = async () => {
    dismissAssistantPrompt(prompt.blockKey);
    await startPomodoroForTaskAndOpen(task, prompt.block);
  };

  const handleSkip = async () => {
    dismissAssistantPrompt(prompt.blockKey);
    await skipActiveTask(task);
  };

  const handleReschedule = () => {
    dismissAssistantPrompt(prompt.blockKey);
    navigate('/plan');
  };

  return (
    <AnimatePresence>
      <motion.aside
        key={prompt.blockKey + prompt.type}
        className="execution-assistant"
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        transition={{ duration: 0.2 }}
        aria-live="polite"
      >
        <button type="button" className="execution-assistant__close" onClick={handleDismiss} aria-label="Dismiss">
          <HiX />
        </button>

        {prompt.type === 'start' && (
          <>
            <div className="execution-assistant__label">It&apos;s time to work on</div>
            <h3 className="execution-assistant__title">{task.title}</h3>
            <div className="execution-assistant__meta">Estimated {estimatedMinutes} min</div>
          </>
        )}

        {prompt.type === 'upcoming' && (
          <>
            <div className="execution-assistant__label">Upcoming</div>
            <h3 className="execution-assistant__title">{task.title}</h3>
            <div className="execution-assistant__meta">
              Starts in {prompt.minutesUntil} minute{prompt.minutesUntil === 1 ? '' : 's'}.
            </div>
          </>
        )}

        {prompt.type === 'late' && (
          <>
            <div className="execution-assistant__label">Still planning to work on</div>
            <h3 className="execution-assistant__title">{task.title}?</h3>
            <div className="execution-assistant__meta">{prompt.minutesLate} min past scheduled start</div>
          </>
        )}

        <div className="execution-assistant__timeline">
          {currentTask && <span>Now: {currentTask.title}</span>}
          {nextTask && nextTask.id !== task.id && <span>Next: {nextTask.title}</span>}
          {blockAwareness?.upcomingBreak?.title && (
            <span>Break: {blockAwareness.upcomingBreak.title}</span>
          )}
          {blockAwareness?.upcomingCommitment?.title && (
            <span>Commitment: {blockAwareness.upcomingCommitment.title}</span>
          )}
        </div>

        <div className="execution-assistant__actions">
          {prompt.type !== 'upcoming' && (
            <>
              <button type="button" className="btn btn-primary-gradient btn-sm" onClick={handleStartFocus}>
                Start Focus Session
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleStartPomodoro}>
                Start Pomodoro
              </button>
            </>
          )}

          {prompt.type === 'start' && (
            <div className="execution-assistant__row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleSnooze(10)}>
                Snooze 10 min
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleDismiss}>
                Dismiss
              </button>
            </div>
          )}

          {prompt.type === 'upcoming' && (
            <div className="execution-assistant__row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleDismiss}>
                Dismiss
              </button>
            </div>
          )}

          {prompt.type === 'late' && (
            <>
              <button type="button" className="btn btn-primary-gradient btn-sm" onClick={handleStartFocus}>
                Start Now
              </button>
              <div className="execution-assistant__row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={handleSkip}>
                  Skip
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={handleReschedule}>
                  Reschedule
                </button>
              </div>
            </>
          )}
        </div>
      </motion.aside>
    </AnimatePresence>
  );
}
