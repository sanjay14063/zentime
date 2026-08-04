import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getNextBestTask } from '../services/priorityEngine';
import { startTask } from '../services/executionEngine';
import { getCurrentEnergy, getAdaptivePomodoroLength } from '../services/energyAwareness';
import { db, auth } from '../firebase/config';
import { collection, doc, query, updateDoc, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import Pomodoro from '../components/Pomodoro';
import { usePomodoro } from '../contexts/PomodoroContext';
import { HiArrowRight } from 'react-icons/hi';
import { useAppState } from '../state/appState';
import { buildTaskBehaviorUpdate } from '../services/taskBehaviorEngine';
import { useToast } from '../contexts/ToastContext';
import './PomodoroView.css';

const SWITCH_COOLDOWN_MS = 10 * 60 * 1000;

const PomodoroView = () => {
  const { isRunning, currentSessionType, settings, setSettings } = usePomodoro();
  const { state, dispatch } = useAppState();
  const { show: showToast } = useToast();

  const [currentUser, setCurrentUser] = useState(null);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [selectedTask, setSelectedTask] = useState(null);
  const [switchCooldowns, setSwitchCooldowns] = useState({});

  const currentEnergy = getCurrentEnergy(energyCheckIns);
  const { nextTask, tasks, recentSessions, context } = usePriorityEngine({ currentEnergy });

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  useEffect(() => {
    if (!currentUser) return undefined;
    const q = query(collection(db, 'energy_checkins'), where('userId', '==', currentUser.uid));
    return onSnapshot(q, (snapshot) => {
      setEnergyCheckIns(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)));
    });
  }, [currentUser]);

  useEffect(() => {
    if (nextTask && !selectedTask) setSelectedTask(nextTask.task);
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
  }), [adaptiveLength, settings]);

  useEffect(() => {
    if (!selectedTask) return;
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
  }, [adaptiveLength, selectedTask, isRunning, currentSessionType, setSettings, settings]);

  const switchCandidate = useMemo(() => {
    const now = Date.now();
    const activeTaskId = state.currentTaskId || selectedTask?.id;
    const pool = tasks.filter((t) =>
      t.id && t.id !== activeTaskId && !t.completed && t.status !== 'completed' && !t.isBlocked
      && Number(switchCooldowns[t.id] || 0) <= now
    );
    return getNextBestTask(pool.length ? pool : tasks.filter((t) => t.id !== activeTaskId && !t.completed), context);
  }, [tasks, selectedTask?.id, state.currentTaskId, switchCooldowns, context]);

  const handleSwitchTask = async () => {
    const candidate = switchCandidate;
    if (!candidate?.task || candidate.blocked) return;
    const switchedAway = state.currentTaskId || selectedTask?.id;
    if (switchedAway && switchedAway !== candidate.task.id) {
      setSwitchCooldowns((c) => ({ ...c, [switchedAway]: Date.now() + SWITCH_COOLDOWN_MS }));
    }
    setSelectedTask(candidate.task);
    const engineState = startTask(candidate.task.id);
    dispatch({ type: 'SET_EXECUTION_STATE', payload: engineState });
    showToast(`Now focusing on ${candidate.task.title}`, { soundEvent: 'timer_start', duration: 1800 });
    try {
      await updateDoc(doc(db, 'tasks', candidate.task.id), buildTaskBehaviorUpdate(candidate.task, 'start'));
    } catch (error) {
      console.error('Error switching task:', error);
    }
  };

  return (
    <motion.div
      className="pomodoro-page page-shell"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      <header className="pomodoro-page__header">
        <h1 className="pomodoro-page__title">Focus</h1>
      </header>

      <div className="pomodoro-page__layout">
        <div className="pomodoro-page__timer">
          <Pomodoro
            settings={pomodoroSettings}
            currentTaskTitle={selectedTask?.title}
          />
        </div>

        {selectedTask && (
          <aside className="pomodoro-page__task">
            <div className="pomodoro-task-card">
              <span className="pomodoro-task-card__label">Current task</span>
              <h2 className="pomodoro-task-card__title">{selectedTask.title}</h2>
              {selectedTask.outcome && (
                <p className="pomodoro-task-card__outcome">{selectedTask.outcome}</p>
              )}
              <div className="pomodoro-task-card__meta">
                {adaptiveLength} min session
                {isRunning && currentSessionType === 'focus' && (
                  <span className="badge badge--primary">Active</span>
                )}
              </div>
              {nextTask?.explanation && (
                <p className="pomodoro-task-card__why">{nextTask.explanation}</p>
              )}
              {switchCandidate?.task && (
                <button
                  className="btn btn-ghost btn-sm pomodoro-task-card__switch"
                  onClick={handleSwitchTask}
                  type="button"
                >
                  <HiArrowRight className="icon icon-sm" />
                  Switch task
                </button>
              )}
            </div>
          </aside>
        )}
      </div>
    </motion.div>
  );
};

export default PomodoroView;
