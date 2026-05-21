import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getCurrentEnergy, getAdaptivePomodoroLength } from '../services/energyAwareness';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import Pomodoro from '../components/Pomodoro';
import { usePomodoro } from '../contexts/PomodoroContext';
import { HiLightningBolt, HiCheckCircle, HiArrowRight, HiClock } from 'react-icons/hi';

const PomodoroView = () => {
  const {
    isRunning,
    currentSessionType,
    timeRemaining,
    sessionCount,
    settings,
    setSettings,
  } = usePomodoro();

  const [currentUser, setCurrentUser] = useState(null);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [selectedTask, setSelectedTask] = useState(null);

  const currentEnergy = getCurrentEnergy(energyCheckIns);

  const { nextTask, tasks, recentSessions } = usePriorityEngine({
    currentEnergy,
  });

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (currentUser) {
      const checkInsRef = collection(db, 'energy_checkins');
      const q = query(checkInsRef, where('userId', '==', currentUser.uid));

      const unsubscribe = onSnapshot(q, (snapshot) => {
        const fetched = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
        setEnergyCheckIns(fetched);
      });

      return () => unsubscribe();
    }
  }, [currentUser]);

  useEffect(() => {
    if (nextTask && !selectedTask) {
      setSelectedTask(nextTask.task);
    }
  }, [nextTask, selectedTask]);

  const adaptiveLength = useMemo(() => {
    if (!selectedTask) return Math.round(settings.focusDuration / 60);
    const recentTaskSessions = recentSessions?.filter((s) => s.taskId === selectedTask.id) || [];
    return getAdaptivePomodoroLength(selectedTask, currentEnergy, recentTaskSessions);
  }, [selectedTask, recentSessions, currentEnergy, settings.focusDuration]);

  const pomodoroSettings = useMemo(() => ({
    workDuration: adaptiveLength,
    shortBreakDuration: Math.round(settings.shortBreakDuration / 60),
    longBreakDuration: Math.round(settings.longBreakDuration / 60),
    longBreakInterval: settings.longBreakInterval,
    autoStartBreaks: settings.autoStartBreaks,
    autoStartPomodoros: settings.autoStartPomodoros,
    soundEnabled: settings.soundEnabled,
  }), [
    adaptiveLength,
    settings.shortBreakDuration,
    settings.longBreakDuration,
    settings.longBreakInterval,
    settings.autoStartBreaks,
    settings.autoStartPomodoros,
    settings.soundEnabled,
  ]);

  useEffect(() => {
    if (!selectedTask) return;

    const shouldSyncDuration = !isRunning || currentSessionType === 'focus';
    setSettings({
      focusDuration: adaptiveLength * 60,
      shortBreakDuration: settings.shortBreakDuration,
      longBreakDuration: settings.longBreakDuration,
      longBreakInterval: settings.longBreakInterval,
      autoStartBreaks: settings.autoStartBreaks,
      autoStartPomodoros: settings.autoStartPomodoros,
      soundEnabled: settings.soundEnabled,
    }, { syncTimeRemaining: shouldSyncDuration && !isRunning });
  }, [adaptiveLength, selectedTask, isRunning, currentSessionType, setSettings, settings.shortBreakDuration, settings.longBreakDuration, settings.longBreakInterval, settings.autoStartBreaks, settings.autoStartPomodoros, settings.soundEnabled]);

  const completedToday = recentSessions?.filter(s => {
    const sessionDate = new Date(s.createdAt);
    const today = new Date();
    return sessionDate.toDateString() === today.toDateString();
  }).length || 0;

  const taskRecentSessions = recentSessions?.filter(s => selectedTask && s.taskId === selectedTask.id) || [];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: '100%',
        backgroundColor: 'var(--bg-color)',
        padding: 'var(--spacing-6)',
      }}
    >
      <div style={{
        marginBottom: 'var(--spacing-6)',
        paddingBottom: 'var(--spacing-4)',
        borderBottom: '1px solid var(--border-color)',
      }}>
        <h1 style={{
          fontSize: '32px',
          fontWeight: 700,
          color: 'var(--text-color-dark)',
          margin: '0 0 var(--spacing-2) 0',
          letterSpacing: '-0.03em',
        }}>
          Pomodoro Timer
        </h1>
        <p style={{
          fontSize: '15px',
          color: 'var(--text-color-light)',
          margin: 0,
        }}>
          Shared timer state, instant start, route-safe persistence
        </p>
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: 'var(--spacing-6)',
        flex: 1,
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}>
          <Pomodoro
            settings={pomodoroSettings}
          />
        </div>

        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--spacing-4)',
        }}>
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            style={{
              padding: 'var(--spacing-4)',
              backgroundColor: 'var(--secondary-bg)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--border-color)',
            }}
          >
            <h3 style={{
              fontSize: '16px',
              fontWeight: 600,
              color: 'var(--text-color-dark)',
              margin: '0 0 var(--spacing-3) 0',
            }}>
              Timer State
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-color-light)' }}>Running</span>
                <strong style={{ color: isRunning ? '#10b981' : 'var(--text-color-dark)' }}>
                  {isRunning ? 'Yes' : 'No'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-color-light)' }}>Session</span>
                <strong style={{ color: 'var(--text-color-dark)', textTransform: 'capitalize' }}>
                  {currentSessionType}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-color-light)' }}>Time remaining</span>
                <strong style={{ color: 'var(--primary-color)' }}>
                  {Math.floor(timeRemaining / 60).toString().padStart(2, '0')}:{String(timeRemaining % 60).padStart(2, '0')}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-color-light)' }}>Completed today</span>
                <strong style={{ color: 'var(--text-color-dark)' }}>{completedToday}</strong>
              </div>
            </div>
          </motion.div>

          {selectedTask && (
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              style={{
                padding: 'var(--spacing-4)',
                backgroundColor: 'var(--secondary-bg)',
                borderRadius: 'var(--radius-lg)',
                border: '1px solid var(--border-color)',
              }}
            >
              <h3 style={{
                fontSize: '16px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
                margin: '0 0 var(--spacing-3) 0',
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
              }}>
                <HiLightningBolt style={{ color: 'var(--primary-color)' }} />
                Current Task
              </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
                <div>
                  <div style={{ fontSize: '12px', color: 'var(--text-color-light)' }}>Title</div>
                  <div style={{ fontSize: '14px', color: 'var(--text-color-dark)', fontWeight: 500 }}>
                    {selectedTask.title}
                  </div>
                </div>

                {selectedTask.outcome && (
                  <div>
                    <div style={{ fontSize: '12px', color: 'var(--text-color-light)' }}>Target Outcome</div>
                    <div style={{ fontSize: '14px', color: 'var(--text-color-dark)' }}>
                      {selectedTask.outcome}
                    </div>
                  </div>
                )}

                <div>
                  <div style={{ fontSize: '12px', color: 'var(--text-color-light)' }}>Adaptive Length</div>
                  <div style={{ fontSize: '14px', color: 'var(--text-color-dark)' }}>
                    {adaptiveLength} minutes
                  </div>
                </div>

                {nextTask && (
                  <div style={{ fontSize: '13px', color: 'var(--text-color-light)', fontStyle: 'italic' }}>
                    Why now: {nextTask.explanation}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.2 }}
            style={{
              padding: 'var(--spacing-4)',
              backgroundColor: 'var(--secondary-bg)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--border-color)',
            }}
          >
            <h3 style={{
              fontSize: '16px',
              fontWeight: 600,
              color: 'var(--text-color-dark)',
              margin: '0 0 var(--spacing-3) 0',
            }}>
              Quick Actions
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
              <button
                onClick={() => {
                  if (nextTask) {
                    setSelectedTask(nextTask.task);
                  }
                }}
                style={{
                  padding: 'var(--spacing-2) var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-color)',
                  color: 'var(--text-color)',
                  fontSize: '14px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  transition: 'all var(--transition-fast)',
                  textAlign: 'left',
                }}
              >
                Switch to Next Task
              </button>
            </div>
          </motion.div>
        </div>
      </div>

      <div style={{
        marginTop: 'var(--spacing-4)',
        display: 'flex',
        gap: 'var(--spacing-4)',
        alignItems: 'center',
      }}>
        <div style={{
          fontSize: '13px',
          color: 'var(--text-color-light)',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--spacing-2)',
        }}>
          <HiCheckCircle />
          Sessions completed today: {completedToday}
        </div>
        <div style={{
          fontSize: '13px',
          color: 'var(--text-color-light)',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--spacing-2)',
        }}>
          <HiClock />
          Task history: {taskRecentSessions.length} recent session(s)
        </div>
        <div style={{
          marginLeft: 'auto',
          fontSize: '13px',
          color: 'var(--text-color-light)',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--spacing-2)',
        }}>
          <HiArrowRight />
          Timer persists across routes
        </div>
      </div>
    </motion.div>
  );
};

export default PomodoroView;
