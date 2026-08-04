import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { HiPause, HiPlay, HiX, HiCheckCircle } from 'react-icons/hi';
import { db, auth } from '../firebase/config';
import { collection, addDoc, doc, updateDoc } from 'firebase/firestore';
import { formatTaskDuration, updateEstimatedDuration, saveActionCue } from '../services/taskBehaviorEngine';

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
    const duration = Math.max(5, configuredDuration) * 60;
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
      }, 100); // Update every 100ms for smooth countdown
    } else if (!isRunning && pausedAtRef.current) {
      setSecondsLeft(Math.max(0, Math.ceil((pausedAtRef.current - (endTimestamp - totalDurationSeconds * 1000)) / 1000)));
    }

    return () => clearInterval(timerRef.current);
  }, [isRunning, endTimestamp, totalDurationSeconds]);

  useEffect(() => {
    if (secondsLeft === 0 && !hasLoggedSession) {
      const logSession = async () => {
        if (!auth.currentUser) return;

        try {
          const actualMinutes = Math.max(
            1,
            Math.round((new Date() - startedAtRef.current) / 1000 / 60)
          );

          await addDoc(collection(db, 'pomodoro_sessions'), {
            userId: auth.currentUser.uid,
            taskId: task.id,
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
          vibrate([50, 50, 100]); // Medium impact haptic
          playTone(780, 0.18);
          setTimeout(() => playTone(980, 0.2), 180);
        } catch (error) {
          console.error('Error saving focus session:', error);
        }
      };

      logSession();
    }
  }, [secondsLeft, hasLoggedSession, currentEnergy, onComplete, task]);

  const toggleRunning = () => {
    playTone(540, 0.05);
    vibrate([10]);
    if (isRunning) {
      pausedAtRef.current = Date.now();
      setIsRunning(false);
    } else {
      // Resume, adjust end timestamp by the time we were paused
      if (pausedAtRef.current) {
        const pauseDuration = Date.now() - pausedAtRef.current;
        setEndTimestamp(prev => prev + pauseDuration);
        pausedAtRef.current = null;
      }
      setIsRunning(true);
    }
  };

  const completeTask = async (continueNext = false) => {
    vibrate([10]);
    playTone(600, 0.05);
    setCompletionSaving(true);
    try {
      await onComplete?.({ ...task, sessionOutcome: 'complete' }, { continueNext });
    } finally {
      setCompletionSaving(false);
    }
  };

  const completePartially = async () => {
    vibrate([10]);
    playTone(500, 0.05);
    setCompletionSaving(true);
    try {
      await onComplete?.({ ...task, sessionOutcome: 'partial' }, { continueNext: false });
    } finally {
      setCompletionSaving(false);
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
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 3000,
        background: 'radial-gradient(circle at top, rgba(34, 197, 94, 0.18), transparent 35%), linear-gradient(180deg, #020617, #0f172a 65%, #020617)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--spacing-4)',
      }}
    >
      <div
        style={{
          width: 'min(680px, 100%)',
          padding: 'var(--spacing-6)',
          borderRadius: '28px',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          background: 'rgba(15, 23, 42, 0.9)',
          color: 'white',
          boxShadow: '0 40px 120px rgba(0, 0, 0, 0.45)',
        }}
      >
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'start',
          gap: 'var(--spacing-4)',
          marginBottom: 'var(--spacing-5)',
        }}>
          <div>
            <div style={{
              fontSize: '12px',
              textTransform: 'uppercase',
              letterSpacing: '0.12em',
              color: 'rgba(255, 255, 255, 0.55)',
              marginBottom: 'var(--spacing-2)',
            }}>
              Focus Mode
            </div>
            <h2 style={{
              fontSize: '30px',
              margin: 0,
              lineHeight: 1.1,
            }}>
              {task.title}
            </h2>
            <p style={{
              margin: 'var(--spacing-2) 0 0',
              color: 'rgba(255, 255, 255, 0.72)',
              fontSize: '14px',
            }}>
              {formatTaskDuration(task)} planned • energy {currentEnergy}
            </p>
          </div>

          <button
          onClick={handleExit}
          style={{
              width: '40px',
              height: '40px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              background: 'rgba(255, 255, 255, 0.05)',
              color: 'white',
              cursor: 'pointer',
            }}
            aria-label="Exit focus mode"
          >
            <HiX />
          </button>
        </div>

        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 20 }}
          style={{
            padding: 'var(--spacing-5)',
            borderRadius: '22px',
            background: 'rgba(255, 255, 255, 0.05)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            marginBottom: 'var(--spacing-5)',
          }}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'end',
            gap: 'var(--spacing-4)',
            marginBottom: 'var(--spacing-3)',
          }}>
            <motion.div
              key={`${minutes}-${seconds}`}
              initial={{ y: 5, opacity: 0.8 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 0.15 }}
              style={{
                fontSize: '64px',
                fontWeight: 800,
                letterSpacing: '-0.06em',
                lineHeight: 1,
                fontVariantNumeric: 'tabular-nums',
              }}>
              {String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
            </motion.div>
            <div style={{
              minWidth: '120px',
              textAlign: 'right',
              color: 'rgba(255, 255, 255, 0.65)',
              fontSize: '14px',
            }}>
              {isRunning ? 'Running' : 'Paused'}
            </div>
          </div>

          <div style={{
            height: '12px',
            borderRadius: '999px',
            background: 'rgba(255, 255, 255, 0.08)',
            overflow: 'hidden',
          }}>
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${progress}%` }}
              transition={{ type: 'spring', stiffness: 100, damping: 20 }}
              style={{
                height: '100%',
                borderRadius: '999px',
                background: 'linear-gradient(90deg, #22c55e, #38bdf8)',
              }} />
          </div>
        </motion.div>

        <div style={{
          display: 'flex',
          gap: 'var(--spacing-3)',
          justifyContent: 'center',
          flexWrap: 'wrap',
        }}>
          <motion.button
            whileHover={{ scale: 1.02, backgroundColor: 'rgba(255, 255, 255, 0.08)' }}
            whileTap={{ scale: 0.98 }}
            onClick={toggleRunning}
            style={{
              padding: 'var(--spacing-3) var(--spacing-5)',
              borderRadius: '16px',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              background: 'rgba(255, 255, 255, 0.05)',
              color: 'white',
              fontSize: '15px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
            }}
          >
            {isRunning ? <HiPause /> : <HiPlay />}
            {isRunning ? 'Pause' : 'Resume'}
          </motion.button>

          <motion.button
            whileHover={{ scale: 1.02, backgroundColor: 'rgba(255, 255, 255, 0.08)' }}
            whileTap={{ scale: 0.98 }}
            onClick={handleExit}
            style={{
              padding: 'var(--spacing-3) var(--spacing-5)',
              borderRadius: '16px',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              background: 'rgba(255, 255, 255, 0.05)',
              color: 'white',
              fontSize: '15px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
            }}
          >
            <HiX />
            Exit
          </motion.button>

          {hasLoggedSession && !sessionEnded && (
            <div style={{
              padding: 'var(--spacing-3) var(--spacing-5)',
              borderRadius: '16px',
              border: '1px solid rgba(34, 197, 94, 0.25)',
              background: 'rgba(34, 197, 94, 0.12)',
              color: '#bbf7d0',
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
              fontWeight: 600,
            }}>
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
            style={{
              marginTop: 'var(--spacing-4)',
              padding: 'var(--spacing-4)',
              borderRadius: '16px',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              background: 'rgba(255, 255, 255, 0.04)',
            }}>
            <div style={{ marginBottom: 'var(--spacing-1)', fontWeight: 600 }}>Nice. Keep the thread warm.</div>
            <div style={{ marginBottom: 'var(--spacing-3)', color: 'rgba(255,255,255,0.68)', fontSize: 13 }}>
              Mark the task, then continue while the start cost is low.
            </div>
            {nextTask && (
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                disabled={completionSaving}
                onClick={() => completeTask(true)}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: 12,
                  border: 'none',
                  background: 'linear-gradient(135deg, #22c55e, #0ea5e9)',
                  color: 'white',
                  cursor: completionSaving ? 'wait' : 'pointer',
                  fontWeight: 700,
                  marginBottom: 'var(--spacing-2)',
                  textAlign: 'left',
                }}
              >
                Continue with: {nextTask.title}
              </motion.button>
            )}
            <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                disabled={completionSaving}
                onClick={() => completeTask(false)}
                style={{ flex: 1, padding: '10px', borderRadius: 12, border: 'none', background: nextTask ? 'rgba(34,197,94,0.22)' : '#22c55e', color: 'white', cursor: completionSaving ? 'wait' : 'pointer' }}
              >
                Complete
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                disabled={completionSaving}
                onClick={completePartially}
                style={{ flex: 1, padding: '10px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: 'white', cursor: completionSaving ? 'wait' : 'pointer' }}
              >
                Partially Complete
              </motion.button>
            </div>
          </motion.div>
        )}
      </div>
    </motion.div>
  );
};

export default FocusMode;
