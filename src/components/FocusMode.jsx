import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { HiPause, HiPlay, HiX, HiCheckCircle } from 'react-icons/hi';
import { db, auth } from '../firebase/config';
import { collection, addDoc, doc, updateDoc } from 'firebase/firestore';
import { formatTaskDuration, updateEstimatedDuration, saveActionCue } from '../services/taskBehaviorEngine';

const DEFAULT_FOCUS_MINUTES = 25;

const FocusMode = ({ task, onExit, currentEnergy = 'medium', onComplete }) => {
  const [secondsLeft, setSecondsLeft] = useState(DEFAULT_FOCUS_MINUTES * 60);
  const [isRunning, setIsRunning] = useState(true);
  const [hasLoggedSession, setHasLoggedSession] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const timerRef = useRef(null);
  const startedAtRef = useRef(new Date());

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
  const handleExit = () => {
    saveActionCue({
      type: 'next',
      label: 'Choose your next action',
    });
    onExit?.();
  };

  useEffect(() => {
    const configuredDuration = Number(task?.estimatedDuration || task?.estimated_duration || DEFAULT_FOCUS_MINUTES);
    setSecondsLeft(Math.max(5, configuredDuration) * 60);
    setIsRunning(true);
    setHasLoggedSession(false);
    setSessionEnded(false);
    startedAtRef.current = new Date();
    return () => {
      clearInterval(timerRef.current);
    };
  }, [task?.id]);

  useEffect(() => {
    clearInterval(timerRef.current);

    if (!isRunning || secondsLeft <= 0) {
      return undefined;
    }

    timerRef.current = setInterval(() => {
      setSecondsLeft((value) => Math.max(0, value - 1));
    }, 1000);

    return () => clearInterval(timerRef.current);
  }, [isRunning, secondsLeft]);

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
    setIsRunning((value) => !value);
  };

  const completeTask = async () => {
    onComplete?.({ ...task, sessionOutcome: 'complete' });
  };

  const completePartially = async () => {
    onComplete?.({ ...task, sessionOutcome: 'partial' });
  };

  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;
  const totalDuration = Math.max(1, Number(task?.estimatedDuration || task?.estimated_duration || DEFAULT_FOCUS_MINUTES) * 60);
  const progress = Math.min(100, Math.max(0, ((totalDuration - secondsLeft) / totalDuration) * 100));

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
          onClick={() => {
            playTone(420, 0.05);
            onExit();
          }}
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

        <div style={{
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
            <div style={{
              fontSize: '64px',
              fontWeight: 800,
              letterSpacing: '-0.06em',
              lineHeight: 1,
              fontVariantNumeric: 'tabular-nums',
            }}>
              {String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
            </div>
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
            <div style={{
              width: `${progress}%`,
              height: '100%',
              borderRadius: '999px',
              background: 'linear-gradient(90deg, #22c55e, #38bdf8)',
              transition: 'width 0.3s ease',
            }} />
          </div>
        </div>

        <div style={{
          display: 'flex',
          gap: 'var(--spacing-3)',
          justifyContent: 'center',
          flexWrap: 'wrap',
        }}>
          <button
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
          </button>

          <button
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
          </button>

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
          <div style={{
            marginTop: 'var(--spacing-4)',
            padding: 'var(--spacing-4)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            background: 'rgba(255, 255, 255, 0.04)',
          }}>
            <div style={{ marginBottom: 'var(--spacing-3)', fontWeight: 600 }}>Session complete. How did this block go?</div>
            <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
              <button onClick={completeTask} style={{ flex: 1, padding: '10px', borderRadius: 12, border: 'none', background: '#22c55e', color: 'white', cursor: 'pointer' }}>
                Mark Complete
              </button>
              <button onClick={completePartially} style={{ flex: 1, padding: '10px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: 'white', cursor: 'pointer' }}>
                Partially Complete
              </button>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
};

export default FocusMode;
