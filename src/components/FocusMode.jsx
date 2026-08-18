import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { HiPause, HiPlay, HiX, HiCheckCircle } from 'react-icons/hi';
import { db, auth } from '../firebase/config';
import { collection, addDoc, doc, updateDoc } from 'firebase/firestore';
import { formatTaskDuration, updateEstimatedDuration, saveActionCue } from '../services/taskBehaviorEngine';
import { clampFocusTimerMinutes } from '../services/focusSessionMetrics';
import './FocusMode.css';

const DEFAULT_FOCUS_MINUTES = 25;

const FocusMode = ({ task, onExit, currentEnergy = 'medium', onComplete, nextTask = null }) => {
  const [totalDurationSeconds, setTotalDurationSeconds] = useState(DEFAULT_FOCUS_MINUTES * 60);
  const [endTimestamp, setEndTimestamp] = useState(null);
  const [isRunning, setIsRunning] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState(DEFAULT_FOCUS_MINUTES * 60);
  const [hasLoggedSession, setHasLoggedSession] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [completionSaving, setCompletionSaving] = useState(false);
  const timerRef = useRef(null);
  const startedAtRef = useRef(new Date());
  const pausedAtRef = useRef(null);
  const loggedSessionRef = useRef(false);
  const plannedMinutesRef = useRef(DEFAULT_FOCUS_MINUTES);

  const playTone = (frequency = 660, duration = 0.08, type = 'sine') => {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gainNode = context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    oscillator.connect(gainNode);
    gainNode.connect(context.destination);
    gainNode.gain.setValueAtTime(0.08, context.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration);
    oscillator.start();
    oscillator.stop(context.currentTime + duration);
  };

  const vibrate = (pattern = [10]) => {
    if (navigator.vibrate) {
      navigator.vibrate(pattern);
    }
  };

  const handleExit = () => {
    saveActionCue({
      type: 'next',
      label: 'Choose your next action',
    });
    onExit?.();
  };

  useEffect(() => {
    const configuredDuration = Number(task?.estimatedDuration || task?.estimated_duration || DEFAULT_FOCUS_MINUTES);
    const durationMinutes = clampFocusTimerMinutes(configuredDuration);
    const duration = durationMinutes * 60;
    plannedMinutesRef.current = durationMinutes;
    loggedSessionRef.current = false;
    setTotalDurationSeconds(duration);
    setSecondsLeft(duration);
    setIsRunning(true);
    setHasLoggedSession(false);
    setSessionEnded(false);
    startedAtRef.current = new Date();
    setEndTimestamp(Date.now() + duration * 1000);
    pausedAtRef.current = null;
    return () => {
      clearInterval(timerRef.current);
    };
  }, [task?.id]);

  const updateSecondsLeft = () => {
    if (!endTimestamp) return;
    const now = Date.now();
    const remaining = Math.max(0, Math.ceil((endTimestamp - now) / 1000));
    setSecondsLeft(remaining);
    if (remaining === 0 && !hasLoggedSession) {
      setIsRunning(false);
    }
  };

  useEffect(() => {
    clearInterval(timerRef.current);

    if (isRunning && endTimestamp) {
      updateSecondsLeft();
      timerRef.current = setInterval(() => {
        updateSecondsLeft();
      }, 100);
    } else if (!isRunning && pausedAtRef.current) {
      setSecondsLeft(Math.max(0, Math.ceil((pausedAtRef.current - (endTimestamp - totalDurationSeconds * 1000)) / 1000)));
    }

    return () => clearInterval(timerRef.current);
  }, [isRunning, endTimestamp, totalDurationSeconds]);

  useEffect(() => {
    if (secondsLeft !== 0 || hasLoggedSession || loggedSessionRef.current) return;

    loggedSessionRef.current = true;

    const logSession = async () => {
      if (!auth.currentUser) return;

      try {
        const plannedMinutes = plannedMinutesRef.current;
        const actualMinutes = Math.max(1, Math.min(
          plannedMinutes,
          Math.round((Date.now() - startedAtRef.current.getTime()) / 1000 / 60),
        ));

        await addDoc(collection(db, 'pomodoro_sessions'), {
          userId: auth.currentUser.uid,
          taskId: task.id,
          sessionType: 'focus',
          duration: actualMinutes,
          actualDurationMinutes: actualMinutes,
          completed: true,
          perceivedDifficulty: task.perceivedDifficulty || 'medium',
          energyLevel: currentEnergy,
          interrupted: false,
          createdAt: new Date().toISOString(),
        });

        await updateDoc(doc(db, 'tasks', task.id), {
          ...updateEstimatedDuration(task, actualMinutes),
          lastCompletedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });

        saveActionCue({
          type: 'next',
          label: 'Choose your next action',
        });

        setHasLoggedSession(true);
        setSessionEnded(true);
        vibrate([50, 50, 100]);
        playTone(780, 0.18);
        setTimeout(() => playTone(980, 0.2), 180);
      } catch (error) {
        loggedSessionRef.current = false;
        console.error('Error saving focus session:', error);
      }
    };

    logSession();
  }, [secondsLeft, hasLoggedSession, currentEnergy, onComplete, task]);

  const toggleRunning = () => {
    playTone(540, 0.05);
    vibrate([10]);
    if (isRunning) {
      pausedAtRef.current = Date.now();
      setIsRunning(false);
    } else {
      if (pausedAtRef.current) {
        const pauseDuration = Date.now() - pausedAtRef.current;
        setEndTimestamp((prev) => prev + pauseDuration);
        pausedAtRef.current = null;
      }
      setIsRunning(true);
    }
  };

  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;
  const progress = Math.min(100, Math.max(0, ((totalDurationSeconds - secondsLeft) / totalDurationSeconds) * 100));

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
              animate={{ width: `${progress}%` }}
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

          {hasLoggedSession && !sessionEnded && (
            <div className="focus-mode-saved">
              <HiCheckCircle />
              Session saved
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
            <div className="focus-mode-complete__title">Session complete</div>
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
