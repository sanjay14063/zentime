/**
 * "What Should I Do Now?" Global Decision Button
 * 
 * Single tap returns:
 * - Next best task
 * - Rationale
 * - Start Focus Session CTA
 * 
 * Uses Priority Engine, Energy level, Available time window, Timetable, Task decomposition state
 * Must be accessible globally via hotkey or floating button
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getPriorityLabel } from '../services/priorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot, doc, updateDoc } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { HiLightningBolt, HiX, HiPlay } from 'react-icons/hi';
import FocusMode from './FocusMode';
import TaskStartModal from './TaskStartModal';
import { buildTaskBehaviorUpdate, saveActionCue } from '../services/taskBehaviorEngine';
import { ZENTIME_EVENTS } from '../keyboard/shortcuts';
import { useAppState } from '../state/appState';
import { completeTask, skipTask, startTask } from '../services/executionEngine';
import { useToast } from '../contexts/ToastContext';

const DecisionButton = () => {
  const { dispatch } = useAppState();
  const { show: showToast } = useToast();
  const navigate = useNavigate();
  const [currentUser, setCurrentUser] = useState(null);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [showDecision, setShowDecision] = useState(false);
  const [showFocusMode, setShowFocusMode] = useState(false);
  const [pendingTask, setPendingTask] = useState(null);
  const [activeTask, setActiveTask] = useState(null);

  // Get current energy
  const currentEnergy = getCurrentEnergy(energyCheckIns);

  // Use Priority Engine
  const { nextTask, loading } = usePriorityEngine({
    currentEnergy,
  });

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  // Fetch energy check-ins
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
    const open = () => setShowDecision(true);
    window.addEventListener(ZENTIME_EVENTS.OPEN_DECISION, open);
    return () => window.removeEventListener(ZENTIME_EVENTS.OPEN_DECISION, open);
  }, []);

  const handleStartFocus = () => {
    if (nextTask?.task) {
      setPendingTask(nextTask.task);
      setShowDecision(false);
    }
  };

  const handleBeginFocus = async (task) => {
    if (!task) return;
    saveActionCue({
      type: 'current',
      label: task.title,
    });
    dispatch({ type: 'SET_ACTION_CUE', payload: { type: 'current', label: task.title } });
    dispatch({ type: 'SET_EXECUTION_STATE', payload: startTask(task.id) });
    setPendingTask(null);
    setActiveTask(task);
    setShowFocusMode(true);
    showToast(`Focus started: ${task.title}`, { soundEvent: 'timer_start', duration: 1800 });
    try {
      await updateDoc(doc(db, 'tasks', task.id), buildTaskBehaviorUpdate(task, 'start'));
    } catch (error) {
      console.error('Error recording task start:', error);
    }
  };

  const handleDelayTask = async (task, delayMinutes) => {
    if (!task) return;
    setPendingTask(null);
    try {
      await updateDoc(doc(db, 'tasks', task.id), buildTaskBehaviorUpdate(task, 'delay', { delayMinutes }));
    } catch (error) {
      console.error('Error delaying task:', error);
    }
  };

  const handleSkipTask = async (task) => {
    if (!task) return;
    setPendingTask(null);
    try {
      await updateDoc(doc(db, 'tasks', task.id), buildTaskBehaviorUpdate(task, 'skip'));
    } catch (error) {
      console.error('Error skipping task:', error);
    }
  };

  if (!currentUser) return null;

  return (
    <>
      {/* Floating Button */}
      <motion.button
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setShowDecision(true)}
        style={{
          position: 'fixed',
          bottom: 'var(--spacing-6)',
          right: 'var(--spacing-6)',
          width: '64px',
          height: '64px',
          borderRadius: '50%',
          border: 'none',
          backgroundColor: 'var(--primary-color)',
          color: 'white',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          boxShadow: 'var(--shadow-lg)',
          zIndex: 999,
          transition: 'all var(--transition-base)',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.boxShadow = '0 8px 24px rgba(35, 131, 226, 0.4)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.boxShadow = 'var(--shadow-lg)';
        }}
      >
        <HiLightningBolt style={{ fontSize: '28px' }} />
      </motion.button>

      {/* Decision Modal */}
      <AnimatePresence>
        {showDecision && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowDecision(false)}
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.5)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1000,
              padding: 'var(--spacing-4)',
            }}
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: 'var(--secondary-bg)',
                borderRadius: 'var(--radius-lg)',
                padding: 'var(--spacing-6)',
                maxWidth: '500px',
                width: '100%',
                border: '1px solid var(--border-color)',
                boxShadow: 'var(--shadow-lg)',
              }}
            >
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 'var(--spacing-6)',
              }}>
                <h2 style={{
                  fontSize: '24px',
                  fontWeight: 600,
                  color: 'var(--text-color-dark)',
                  margin: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-2)',
                }}>
                  <HiLightningBolt style={{ color: 'var(--primary-color)' }} />
                  What Should I Do Now?
                </h2>
                <button
                  onClick={() => setShowDecision(false)}
                  style={{
                    width: '32px',
                    height: '32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 'var(--radius-md)',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: 'var(--text-color-light)',
                    cursor: 'pointer',
                    transition: 'all var(--transition-fast)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'var(--hover-bg)';
                    e.currentTarget.style.color = 'var(--text-color-dark)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                    e.currentTarget.style.color = 'var(--text-color-light)';
                  }}
                >
                  <HiX style={{ fontSize: '20px' }} />
                </button>
              </div>

              {loading ? (
                <div style={{
                  padding: 'var(--spacing-8)',
                  textAlign: 'center',
                  color: 'var(--text-color-light)',
                }}>
                  Analyzing your tasks...
                </div>
              ) : nextTask ? (
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--spacing-4)',
                }}>
                  <div style={{
                    padding: 'var(--spacing-4)',
                    backgroundColor: 'rgba(35, 131, 226, 0.1)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid rgba(35, 131, 226, 0.3)',
                  }}>
                    <h3 style={{
                      fontSize: '20px',
                      fontWeight: 600,
                      color: 'var(--text-color-dark)',
                      margin: '0 0 var(--spacing-2) 0',
                    }}>
                      {nextTask.task.title}
                    </h3>
                    {nextTask.task.outcome && (
                      <p style={{
                        fontSize: '14px',
                        color: 'var(--text-color)',
                        margin: '0 0 var(--spacing-2) 0',
                      }}>
                        <strong>Outcome:</strong> {nextTask.task.outcome}
                      </p>
                    )}
                    <p style={{
                      fontSize: '13px',
                      color: 'var(--text-color-light)',
                      margin: 0,
                      fontStyle: 'italic',
                    }}>
                      {nextTask.explanation}
                    </p>
                  </div>

                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 'var(--spacing-2)',
                    padding: 'var(--spacing-3)',
                    backgroundColor: 'var(--bg-color)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                  }}>
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}>
                      <span style={{
                        fontSize: '13px',
                        color: 'var(--text-color-light)',
                      }}>
                        Priority
                      </span>
                      <span style={{
                        fontSize: '16px',
                        fontWeight: 600,
                        color: 'var(--primary-color)',
                      }}>
                        {getPriorityLabel(nextTask.priorityScore)}
                      </span>
                    </div>
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}>
                      <span style={{
                        fontSize: '13px',
                        color: 'var(--text-color-light)',
                      }}>
                        Current Energy
                      </span>
                      <span style={{
                        fontSize: '16px',
                        fontWeight: 600,
                        color: currentEnergy === 'high' ? '#10b981' : currentEnergy === 'medium' ? '#f59e0b' : '#ef4444',
                        textTransform: 'capitalize',
                      }}>
                        {currentEnergy}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={handleStartFocus}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 'var(--spacing-2)',
                      padding: 'var(--spacing-3)',
                      borderRadius: 'var(--radius-md)',
                      border: 'none',
                      backgroundColor: 'var(--primary-color)',
                      color: 'white',
                      fontSize: '16px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      transition: 'all var(--transition-fast)',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--primary-hover)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--primary-color)';
                    }}
                  >
                    <HiPlay style={{ fontSize: '20px' }} />
                    Start Focus Session
                  </button>

                  <button
                    onClick={() => navigate('/tasks')}
                    style={{
                      width: '100%',
                      padding: 'var(--spacing-2)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'transparent',
                      color: 'var(--text-color)',
                      fontSize: '14px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      transition: 'all var(--transition-fast)',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--hover-bg)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    View All Tasks
                  </button>
                </div>
              ) : (
                <div style={{
                  padding: 'var(--spacing-8)',
                  textAlign: 'center',
                  color: 'var(--text-color-light)',
                }}>
                  <p style={{ margin: 0 }}>No tasks available. Add a task to get started!</p>
                </div>
              )}

              <div style={{
                marginTop: 'var(--spacing-4)',
                paddingTop: 'var(--spacing-4)',
                borderTop: '1px solid var(--border-color)',
                fontSize: '12px',
                color: 'var(--text-color-light)',
                textAlign: 'center',
              }}>
                Press <kbd style={{
                  padding: '2px 6px',
                  backgroundColor: 'var(--bg-color)',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                }}>?</kbd> anytime to open this
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Focus Mode */}
      {showFocusMode && (activeTask || nextTask?.task) && (
        <FocusMode
          task={activeTask || nextTask.task}
          currentEnergy={currentEnergy}
          onExit={() => {
            setShowFocusMode(false);
            setActiveTask(null);
          }}
          onComplete={(completedTask) => {
            const task = completedTask || activeTask || nextTask?.task;
            const completed = task?.sessionOutcome !== 'partial';
            if (task?.id) {
              dispatch({ type: 'SET_EXECUTION_STATE', payload: completed ? completeTask(task.id) : skipTask(task.id) });
              updateDoc(doc(db, 'tasks', task.id), {
                ...buildTaskBehaviorUpdate(task, completed ? 'complete' : 'delay', completed ? {} : { delayMinutes: 15 }),
                completed,
                status: completed ? 'completed' : 'pending',
                completedAt: completed ? new Date().toISOString() : null,
                updatedAt: new Date().toISOString(),
              }).catch((error) => console.error('Error completing task:', error));
              showToast(completed ? 'Task complete. Momentum building.' : 'Progress saved.', { duration: 2200 });
            }
            setShowFocusMode(false);
            setActiveTask(null);
          }}
        />
      )}

      {pendingTask && (
        <TaskStartModal
          task={pendingTask}
          onStart={() => handleBeginFocus(pendingTask)}
          onDelay={(minutes) => handleDelayTask(pendingTask, minutes)}
          onSkip={() => handleSkipTask(pendingTask)}
          onClose={() => setPendingTask(null)}
        />
      )}
    </>
  );
};

export default DecisionButton;
