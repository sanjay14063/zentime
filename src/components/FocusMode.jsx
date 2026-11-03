import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { HiPause, HiPlay, HiX, HiCheckCircle } from 'react-icons/hi';
import { db, auth } from '../firebase/config';
import { doc, updateDoc } from 'firebase/firestore';
import { formatTaskDuration, updateEstimatedDuration, saveActionCue } from '../services/taskBehaviorEngine';
import { clampFocusTimerMinutes } from '../services/focusSessionMetrics';
import { usePomodoro } from '../contexts/PomodoroContext';
import { FOCUS_SESSION_STATUS } from '../services/focusSessionRecord';
import { POMODORO_PHASE, POMODORO_STATUS } from '../services/pomodoroTimer';
import { unlockAudio } from '../services/soundEngine';
import './FocusMode.css';

const DEFAULT_FOCUS_MINUTES = 25;

const FocusMode = ({ task, onExit, currentEnergy = 'medium', onComplete, nextTask = null }) => {
  const {
    startTimer,
    pauseTimer,
    resumeTimer,
    timeRemaining,
    progressPercent,
    status,
    isRunning,
    associatedTaskId,
    lastCompletedSession,
    elapsedMs,
    sessionId,
  } = usePomodoro();

  const [sessionEnded, setSessionEnded] = useState(false);
  const [completionSaving, setCompletionSaving] = useState(false);
  const overlaySessionIdRef = useRef(null);
  const startedRef = useRef(false);
  const estimateUpdatedRef = useRef(false);

  useEffect(() => {
    startedRef.current = false;
    overlaySessionIdRef.current = null;
    estimateUpdatedRef.current = false;
    setSessionEnded(false);

    const durationMinutes = clampFocusTimerMinutes(
      Number(task?.estimatedDuration || task?.estimated_duration || DEFAULT_FOCUS_MINUTES),
    );
    unlockAudio();
    startTimer({
      associatedTaskId: task.id,
      associatedProjectId: task.projectId || null,
      durationMs: durationMinutes * 60 * 1000,
      phase: POMODORO_PHASE.FOCUS,
    });
    startedRef.current = true;
  }, [task?.id]);

  useEffect(() => {
    if (sessionId && associatedTaskId === task.id && isRunning) {
      overlaySessionIdRef.current = sessionId;
    }
  }, [sessionId, associatedTaskId, task.id, isRunning]);

  useEffect(() => {
    const outcome = lastCompletedSession;
    if (!outcome?.sessionId) return;
    if (overlaySessionIdRef.current && outcome.sessionId !== overlaySessionIdRef.current) return;
    if (outcome.associatedTaskId && outcome.associatedTaskId !== task.id) return;
    if (outcome.outcome !== FOCUS_SESSION_STATUS.COMPLETED) return;
    if ((outcome.phase || outcome.sessionType) !== POMODORO_PHASE.FOCUS) return;
    setSessionEnded(true);

    if (estimateUpdatedRef.current || !auth.currentUser) return;
    estimateUpdatedRef.current = true;
    const actualMinutes = Math.max(1, Math.round((outcome.elapsedMs || elapsedMs || 0) / 60000));
    updateDoc(doc(db, 'tasks', task.id), {
      ...updateEstimatedDuration(task, actualMinutes),
      updatedAt: new Date().toISOString(),
    }).catch((error) => console.error('Error updating task estimate:', error));
    saveActionCue({
      type: 'next',
      label: 'Choose your next action',
    });
  }, [lastCompletedSession, task, elapsedMs]);

  const handleExit = () => {
    saveActionCue({
      type: 'next',
      label: 'Choose your next action',
    });
    onExit?.();
  };

  const toggleRunning = () => {
    if (status === POMODORO_STATUS.RUNNING) {
      pauseTimer();
      return;
    }
    resumeTimer();
  };

  const minutes = Math.floor(timeRemaining / 60);
  const seconds = timeRemaining % 60;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="focus-mode-overlay"
    >
      <div className="focus-mode-card">
        <div className="focus-mode-card__header">
          <div>
            <div className="focus-mode-card__eyebrow">Focus Mode</div>
            <h2 className="focus-mode-card__title">{task.title}</h2>
            <p className="focus-mode-card__meta">
              {formatTaskDuration(task)} planned · energy {currentEnergy}
            </p>
          </div>

          <button
            type="button"
            onClick={handleExit}
            className="focus-mode-card__close"
            aria-label="Exit focus mode"
          >
            <HiX />
          </button>
        </div>

        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 20 }}
          className="focus-mode-timer"
        >
          <div className="focus-mode-timer__row">
            <motion.div
              key={`${minutes}-${seconds}`}
              initial={{ y: 5, opacity: 0.8 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 0.15 }}
              className="focus-mode-timer__clock"
            >
              {String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
            </motion.div>
            <div className="focus-mode-timer__status">
              {isRunning ? 'Running' : 'Paused'}
            </div>
          </div>

          <div className="focus-mode-timer__bar">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${progressPercent}%` }}
              transition={{ type: 'spring', stiffness: 100, damping: 20 }}
              className="focus-mode-timer__fill"
            />
          </div>
        </motion.div>

        <div className="focus-mode-controls">
          <button type="button" className="btn btn-primary-gradient btn-lg" onClick={toggleRunning}>
            {isRunning ? <HiPause /> : <HiPlay />}
            {isRunning ? 'Pause' : 'Resume'}
          </button>
          <button type="button" className="btn btn-secondary btn-lg" onClick={handleExit}>
            <HiX />
            Exit
          </button>

          {sessionEnded && (
            <div className="focus-mode-saved">
              <HiCheckCircle />
              Focus session complete
            </div>
          )}
        </div>

        {sessionEnded && (
          <motion.div
            initial={{ y: 20, opacity: 0, scale: 0.95 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            transition={{ type: 'spring', stiffness: 250, damping: 25, delay: 0.2 }}
            className="focus-mode-complete"
          >
            <div className="focus-mode-complete__title">Focus session complete</div>
            <div className="focus-mode-complete__subtitle">What would you like to do next?</div>
            <div className="focus-mode-complete__actions">
              {nextTask && (
                <button
                  type="button"
                  className="btn btn-primary-gradient btn-lg btn-block"
                  disabled={completionSaving}
                  onClick={async () => {
                    setCompletionSaving(true);
                    try {
                      await onComplete?.({ ...task, sessionOutcome: 'continue' }, { outcome: 'continue' });
                    } finally {
                      setCompletionSaving(false);
                    }
                  }}
                >
                  Continue{nextTask.title ? `: ${nextTask.title}` : ''}
                </button>
              )}
              <div className="focus-mode-complete__grid">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={completionSaving}
                  onClick={async () => {
                    setCompletionSaving(true);
                    try {
                      await onComplete?.({ ...task, sessionOutcome: 'break' }, { outcome: 'break' });
                    } finally {
                      setCompletionSaving(false);
                    }
                  }}
                >
                  Take Break
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={completionSaving}
                  onClick={async () => {
                    setCompletionSaving(true);
                    try {
                      await onComplete?.({ ...task, sessionOutcome: 'complete' }, { outcome: 'complete' });
                    } finally {
                      setCompletionSaving(false);
                    }
                  }}
                >
                  Complete Task
                </button>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-block"
                disabled={completionSaving}
                onClick={async () => {
                  setCompletionSaving(true);
                  try {
                    await onComplete?.({ ...task, sessionOutcome: 'later' }, { outcome: 'later' });
                  } finally {
                    setCompletionSaving(false);
                  }
                }}
              >
                Continue Later
              </button>
            </div>
          </motion.div>
        )}
      </div>
    </motion.div>
  );
};

export default FocusMode;
