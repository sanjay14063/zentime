import { motion } from 'framer-motion';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot, addDoc, updateDoc, deleteDoc, doc, orderBy, getDocs } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import TaskManager from '../components/TaskManager';
import FocusMode from '../components/FocusMode';
import TaskStartModal from '../components/TaskStartModal';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { updateTaskInferences } from '../services/priorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { normalizeTaskFromDb, serializeTaskForDb, TASK_STATUS } from '../services/normalization';
import { useAppState } from '../state/appState';
import { completeTask, skipTask, startTask } from '../services/executionEngine';
import {
  buildTaskBehaviorUpdate,
  calculateMomentumScore,
  loadPreviousMomentumScore,
  saveMomentumScore,
  getMinimumViableDayTasks,
  saveActionCue,
} from '../services/taskBehaviorEngine';
import { HiLightningBolt, HiInformationCircle } from 'react-icons/hi';

const TaskView = () => {
  const [tasks, setTasks] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [energyWindows, setEnergyWindows] = useState([]);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [focusedTask, setFocusedTask] = useState(null);
  const [pendingTask, setPendingTask] = useState(null);
  const [showPriorityExplanations, setShowPriorityExplanations] = useState(false);
  const [momentumSummary, setMomentumSummary] = useState({
    momentum_score: 0,
    trend: 'stable',
  });

  // Get current energy level
  const currentEnergy = useMemo(() => getCurrentEnergy(energyCheckIns), [energyCheckIns]);
  const { dispatch } = useAppState();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [tagFilter, setTagFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [taskFormSignal, setTaskFormSignal] = useState(0);
  const defaultsSeededRef = useRef(false);
  const updatingTasksRef = useRef(new Set());
  const inferenceRanRef = useRef('');
  const lastNextCueRef = useRef('');
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (statusFilter === 'active' && t.completed) return false;
      if (statusFilter === 'completed' && !t.completed) return false;
      if (projectFilter && t.projectId !== projectFilter) return false;
      if (tagFilter && !(t.tags || []).includes(tagFilter)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        if (!String(t.title || '').toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [tasks, statusFilter, tagFilter, projectFilter, searchQuery]);

  const allTags = useMemo(() => {
    const tagSet = new Set();
    tasks.forEach((t) => (t.tags || []).forEach((tag) => tagSet.add(tag)));
    return [...tagSet].sort();
  }, [tasks]);

  // Priority engine uses full task set; filters apply only to display
  const { nextTask, nextTaskId, allPriorities, projects, recentSessions } = usePriorityEngine({
    tasks,
    currentEnergy,
  });

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (location.state?.openTaskForm) {
      setTaskFormSignal((n) => n + 1);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state?.openTaskForm, location.pathname, navigate]);

  useEffect(() => {
    if (!currentUser || defaultsSeededRef.current) return;
    let cancelled = false;
    (async () => {
      try {
        const pq = query(collection(db, 'projects'), where('userId', '==', currentUser.uid));
        const snap = await getDocs(pq);
        if (cancelled || !snap.empty) return;
        defaultsSeededRef.current = true;
        for (const name of ['Work', 'Study', 'Gym']) {
          await addDoc(collection(db, 'projects'), {
            userId: currentUser.uid,
            name,
            executionMode: 'independent',
            createdAt: new Date().toISOString(),
          });
        }
      } catch (e) {
        console.warn('Default projects seed skipped:', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  useEffect(() => {
    if (currentUser) {
      const tasksCollectionRef = collection(db, 'tasks');
      const q = query(tasksCollectionRef, where('userId', '==', currentUser.uid));

      const unsubscribeSnapshot = onSnapshot(q, (snapshot) => {
        const fetchedTasks = snapshot.docs.map(doc => ({
          ...normalizeTaskFromDb({ id: doc.id, ...doc.data() }),
        })).sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        setTasks(fetchedTasks);
      });
      return () => unsubscribeSnapshot();
    } else {
      setTasks([]);
    }
  }, [currentUser]);
  
  const tasksInferenceSig = useMemo(
    () =>
      tasks
        .filter((t) => t.status !== TASK_STATUS.COMPLETED && !t.completed)
        .map((t) => `${t.id}:${Math.round(t.priorityScore || 0)}`)
        .join('|'),
    [tasks]
  );

  useEffect(() => {
    if (!currentUser || !tasksInferenceSig) return undefined;

    const timeoutId = setTimeout(async () => {
      if (inferenceRanRef.current === tasksInferenceSig) return;

      const context = {
        currentEnergy,
        currentTime: new Date(),
        projects: projects instanceof Map ? projects : new Map(),
        recentSessions: recentSessions || [],
      };

      const incompleteTasks = tasks.filter(
        (t) => t.status !== TASK_STATUS.COMPLETED && !t.completed
      );

      for (const task of incompleteTasks) {
        if (updatingTasksRef.current.has(task.id)) continue;

        const updated = updateTaskInferences(task, context, recentSessions || []);
        const currentScore = Number(task.priorityScore) || 0;
        const newScore = Number(updated.priorityScore) || 0;

        if (!Number.isFinite(newScore) || Math.abs(newScore - currentScore) <= 2) continue;

        updatingTasksRef.current.add(task.id);
        try {
          await updateDoc(doc(db, 'tasks', task.id), {
            priorityScore: updated.priorityScore,
            urgencyScore: updated.urgencyScore,
            procrastinationScore: updated.procrastinationScore,
            cognitiveLoadScore: updated.cognitiveLoadScore,
            energyFitScore: updated.energyFitScore,
            averagePomodorosRequired: updated.averagePomodorosRequired,
            completionSuccessRate: updated.completionSuccessRate,
            updatedAt: new Date().toISOString(),
          });
        } catch (error) {
          console.error('Error updating task inferences:', error);
        } finally {
          updatingTasksRef.current.delete(task.id);
        }
      }

      inferenceRanRef.current = tasksInferenceSig;
    }, 30000);

    return () => clearTimeout(timeoutId);
  }, [tasksInferenceSig, currentEnergy, projects, recentSessions, currentUser, tasks]);

  useEffect(() => {
    if (!currentUser) return;

    const previousScore = loadPreviousMomentumScore(currentUser.uid);
    const summary = calculateMomentumScore({
      tasks,
      sessions: recentSessions || [],
      previousScore,
    });
    setMomentumSummary(summary);
    saveMomentumScore(currentUser.uid, summary.momentum_score);
  }, [tasks, recentSessions, currentUser]);

  const nextTaskTitle = nextTask?.task?.title ?? '';
  const nextTaskBlocked = Boolean(nextTask?.blocked);
  const nextTaskCompleted = Boolean(nextTask?.task?.completed);

  useEffect(() => {
    if (!nextTaskId || !nextTaskTitle) return;
    if (nextTaskCompleted || nextTaskBlocked) return;

    const cueKey = `${nextTaskId}:${nextTaskTitle}`;
    if (lastNextCueRef.current === cueKey) return;
    lastNextCueRef.current = cueKey;

    saveActionCue({ type: 'next', label: nextTaskTitle });
    dispatchRef.current({ type: 'SET_ACTION_CUE', payload: { type: 'next', label: nextTaskTitle } });
  }, [nextTaskId, nextTaskTitle, nextTaskBlocked, nextTaskCompleted]);

  useEffect(() => {
    if (currentUser) {
      const energyWindowsCollectionRef = collection(db, 'energy_patterns');
      const q = query(
        energyWindowsCollectionRef,
        where('userId', '==', currentUser.uid)
      );
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const fetchedWindows = snapshot.docs
          .map(doc => ({
            id: doc.id,
            ...doc.data()
          }))
          .sort((a, b) => {
            if (a.dayOfWeek !== b.dayOfWeek) {
              return (a.dayOfWeek || 0) - (b.dayOfWeek || 0);
            }
            return (a.startTime || '').localeCompare(b.startTime || '');
          });
        setEnergyWindows(fetchedWindows);
      });
      return () => unsubscribe();
    } else {
      setEnergyWindows([]);
    }
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setEnergyCheckIns([]);
      return;
    }

    const checkInsRef = collection(db, 'energy_checkins');

    let unsubscribeMain = null;
    let unsubscribeFallback = null;

    const startMainListener = () => {
      const q = query(
        checkInsRef,
        where('userId', '==', currentUser.uid),
        orderBy('timestamp', 'desc')
      );

      unsubscribeMain = onSnapshot(
        q,
        (snapshot) => {
          const fetched = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
          }));
          setEnergyCheckIns(fetched);
        },
        (error) => {
          if (error.code === 'failed-precondition') {
            console.warn('Missing index for energy_checkins.timestamp. Falling back without orderBy.');

            // Clean up main listener before switching
            if (unsubscribeMain) unsubscribeMain();

            const fallbackQuery = query(
              checkInsRef,
              where('userId', '==', currentUser.uid)
            );

            unsubscribeFallback = onSnapshot(fallbackQuery, (snapshot) => {
              const fetched = snapshot.docs
                .map(doc => ({
                  id: doc.id,
                  ...doc.data()
                }))
                .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

              setEnergyCheckIns(fetched);
            });
          } else {
            console.error('Energy check-ins listener error:', error);
          }
        }
      );
    };

    startMainListener();

    return () => {
      if (unsubscribeMain) unsubscribeMain();
      if (unsubscribeFallback) unsubscribeFallback();
    };
  }, [currentUser]);

  // Sort tasks by priority using Priority Engine (filtered list)
  const { focusTasks, secondaryTasks, otherTasks } = useMemo(() => {
    if (!allPriorities || allPriorities.length === 0) {
      return { focusTasks: [], secondaryTasks: [], otherTasks: [] };
    }

    const incompleteTasks = filteredTasks.filter((task) => task.status !== TASK_STATUS.COMPLETED);
    
    // Create a map of taskId -> priority info
    const priorityMap = new Map();
    allPriorities.forEach(p => {
      priorityMap.set(p.taskId, p);
    });

    // Sort tasks by priority score
    const sortedTasks = [...incompleteTasks].sort((a, b) => {
      const blockedA = priorityMap.get(a.id)?.blocked ? 1 : 0;
      const blockedB = priorityMap.get(b.id)?.blocked ? 1 : 0;
      if (blockedA !== blockedB) return blockedA - blockedB;

      const priorityA = priorityMap.get(a.id)?.priorityScore || 0;
      const priorityB = priorityMap.get(b.id)?.priorityScore || 0;
      if (priorityB !== priorityA) return priorityB - priorityA;

      const orderA = Number(a.sortOrder ?? Number.MAX_SAFE_INTEGER);
      const orderB = Number(b.sortOrder ?? Number.MAX_SAFE_INTEGER);
      if (orderA !== orderB) return orderA - orderB;

      return String(a.id).localeCompare(String(b.id));
    });

    // Top 3 = Focus Tasks, Next 2 = Secondary, Rest = Other
    return {
      focusTasks: sortedTasks.slice(0, 3),
      secondaryTasks: sortedTasks.slice(3, 5),
      otherTasks: sortedTasks.slice(5),
    };
  }, [filteredTasks, allPriorities]);

  // Check if day is overloaded
  const isDayOverloaded = useMemo(() => {
    const highEffortFocusTasks = focusTasks.filter(
      task => task.difficulty === 'high'
    ).length;
    const totalHighMediumEffortTasks = [...focusTasks, ...secondaryTasks].filter(
      task => {
        return task.difficulty === 'high' || task.difficulty === 'medium';
      }
    ).length;

    return highEffortFocusTasks > 2 || totalHighMediumEffortTasks > 4;
  }, [focusTasks, secondaryTasks]);

  const createProject = async (name) => {
    if (!currentUser) return null;
    const ref = await addDoc(collection(db, 'projects'), {
      userId: currentUser.uid,
      name,
      executionMode: 'independent',
      createdAt: new Date().toISOString(),
    });
    return ref.id;
  };

  const renameProject = async (projectId, name) => {
    if (!currentUser || !projectId || !name.trim()) return;
    await updateDoc(doc(db, 'projects', projectId), {
      name: name.trim(),
      updatedAt: new Date().toISOString(),
    });
  };

  const deleteProject = async (projectId) => {
    if (!currentUser || !projectId) return;
    if (!window.confirm('Delete this project? Tasks will stay but lose project assignment.')) return;
    await deleteDoc(doc(db, 'projects', projectId));
    if (projectFilter === projectId) setProjectFilter('');
  };

  const reorderTasks = async (orderedTaskIds) => {
    if (!currentUser) return;
    const writes = orderedTaskIds.map((id, index) =>
      updateDoc(doc(db, 'tasks', id), {
        sortOrder: index,
        updatedAt: new Date().toISOString(),
      })
    );
    await Promise.all(writes);
  };

  const addTask = async (taskData) => {
    if (!currentUser) return null;
    try {
      const docRef = await addDoc(collection(db, 'tasks'), {
        ...serializeTaskForDb({
          ...taskData,
          status: TASK_STATUS.PENDING,
        }, currentUser.uid),
      });
      return docRef.id;
    } catch (error) {
      console.error("Error adding task: ", error);
      return null;
    }
  };

  const updateTask = async (taskId, updates) => {
    if (!currentUser) return;
    try {
      const taskRef = doc(db, 'tasks', taskId);
      const existing = tasks.find((task) => task.id === taskId) || {};
      await updateDoc(taskRef, serializeTaskForDb({ ...existing, ...updates, id: taskId }, currentUser.uid));
    } catch (error) {
      console.error("Error updating task: ", error);
    }
  };

  const deleteTask = async (taskId) => {
    if (!currentUser) return;
    try {
      await deleteDoc(doc(db, 'tasks', taskId));
    } catch (error) {
      console.error("Error deleting task: ", error);
    }
  };

  const toggleTaskComplete = async (taskId) => {
    if (!currentUser) return;
    try {
      const taskRef = doc(db, 'tasks', taskId);
      const taskToToggle = tasks.find(task => task.id === taskId);
      if (taskToToggle) {
        await updateDoc(taskRef, {
          completed: !taskToToggle.completed,
          status: !taskToToggle.completed ? TASK_STATUS.COMPLETED : TASK_STATUS.PENDING,
          completedAt: !taskToToggle.completed ? new Date().toISOString() : null,
          updatedAt: new Date().toISOString()
        });
      }
    } catch (error) {
      console.error("Error toggling task complete: ", error);
    }
  };

  const handleRequestStart = (task) => {
    setPendingTask(task);
  };

  const handleBeginFocus = async (taskId) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    saveActionCue({
      type: 'current',
      label: task.title,
    });
    dispatch({ type: 'SET_ACTION_CUE', payload: { type: 'current', label: task.title } });
    dispatch({ type: 'SET_EXECUTION_STATE', payload: startTask(task.id) });
    setPendingTask(null);
    setFocusedTask(task);

    try {
      await updateDoc(doc(db, 'tasks', task.id), buildTaskBehaviorUpdate(task, 'start'));
    } catch (error) {
      console.error('Error recording task start:', error);
    }
  };

  const handleDelayTask = async (taskId, delayMinutes) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    setPendingTask(null);
    try {
      dispatch({ type: 'SET_EXECUTION_STATE', payload: skipTask(task.id) });
      await updateDoc(doc(db, 'tasks', task.id), buildTaskBehaviorUpdate(task, 'delay', { delayMinutes }));
    } catch (error) {
      console.error('Error delaying task:', error);
    }
  };

  const handleSkipTask = async (taskId) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    setPendingTask(null);
    try {
      dispatch({ type: 'SET_EXECUTION_STATE', payload: skipTask(task.id) });
      await updateDoc(doc(db, 'tasks', task.id), buildTaskBehaviorUpdate(task, 'skip'));
    } catch (error) {
      console.error('Error skipping task:', error);
    }
  };

  const mvdTasks = useMemo(() => getMinimumViableDayTasks(tasks), [tasks]);

  const getTaskStats = () => {
    const totalTasks = filteredTasks.length;
    const completedTasks = filteredTasks.filter((task) => task.completed).length;
    const focusTasksCount = focusTasks.length;
    const secondaryTasksCount = secondaryTasks.length;

    return { totalTasks, completedTasks, focusTasksCount, secondaryTasksCount };
  };

  const stats = getTaskStats();

  const projectList = useMemo(() => {
    if (!(projects instanceof Map)) return [];
    return [...projects.values()].sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''))
    );
  }, [projects]);

  const filterToolbar = (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 'var(--spacing-2)',
        marginBottom: 'var(--spacing-3)',
        alignItems: 'center',
      }}
    >
      <input
        type="search"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="Search titles…"
        aria-label="Search tasks"
        style={{
          flex: '1 1 160px',
          minWidth: '140px',
          padding: 'var(--spacing-2) var(--spacing-3)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--input-border)',
          backgroundColor: 'var(--input-bg)',
          color: 'var(--text-color)',
          fontSize: '14px',
        }}
      />
      <select
        value={statusFilter}
        onChange={(e) => setStatusFilter(e.target.value)}
        aria-label="Filter by status"
        style={{
          padding: 'var(--spacing-2) var(--spacing-3)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--input-border)',
          backgroundColor: 'var(--input-bg)',
          color: 'var(--text-color)',
          fontSize: '13px',
        }}
      >
        <option value="active">Active</option>
        <option value="completed">Completed</option>
        <option value="all">All statuses</option>
      </select>
      <select
        value={tagFilter}
        onChange={(e) => setTagFilter(e.target.value)}
        aria-label="Filter by tag"
        style={{
          padding: 'var(--spacing-2) var(--spacing-3)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--input-border)',
          backgroundColor: 'var(--input-bg)',
          color: 'var(--text-color)',
          fontSize: '13px',
        }}
      >
        <option value="">All tags</option>
        {allTags.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        overflow: 'hidden',
        backgroundColor: 'var(--bg-color)',
      }}
    >
      <div
        style={{
          display: 'flex',
          flex: 1,
          minHeight: 0,
          gap: 'var(--spacing-4)',
        }}
      >
        <aside className="zen-project-nav">
          <div
            style={{
              fontSize: '11px',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--text-color-light)',
              padding: '0 var(--spacing-2)',
              marginBottom: 'var(--spacing-1)',
            }}
          >
            Projects
          </div>
          <button
            type="button"
            className={`zen-project-nav__item${!projectFilter ? ' zen-project-nav__item--active' : ''}`}
            onClick={() => setProjectFilter('')}
          >
            All tasks
          </button>
          {projectList.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`zen-project-nav__item${projectFilter === p.id ? ' zen-project-nav__item--active' : ''}`}
              onClick={() => setProjectFilter(p.id)}
              title={p.executionMode === 'sequential' ? 'Sequential project' : undefined}
            >
              {p.name || 'Untitled'}
              {p.executionMode === 'sequential' ? ' · seq' : ''}
            </button>
          ))}
          {projectFilter && (
            <div style={{ marginTop: 'var(--spacing-3)', paddingTop: 'var(--spacing-2)', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <button
                type="button"
                className="zen-btn zen-btn--ghost zen-btn--sm"
                onClick={async () => {
                  const p = projectList.find((x) => x.id === projectFilter);
                  const name = window.prompt('Rename project', p?.name || '');
                  if (name?.trim()) await renameProject(projectFilter, name);
                }}
              >
                Rename
              </button>
              <button
                type="button"
                className="zen-btn zen-btn--ghost zen-btn--sm"
                onClick={async () => {
                  const p = projectList.find((x) => x.id === projectFilter);
                  const next =
                    p?.executionMode === 'sequential' ? 'independent' : 'sequential';
                  await updateDoc(doc(db, 'projects', projectFilter), {
                    executionMode: next,
                    updatedAt: new Date().toISOString(),
                  });
                }}
              >
                Toggle sequential
              </button>
              <button
                type="button"
                className="zen-btn zen-btn--ghost zen-btn--sm"
                onClick={() => deleteProject(projectFilter)}
              >
                Delete project
              </button>
            </div>
          )}
        </aside>

        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
          }}
        >
          <div style={{ flexShrink: 0, marginBottom: 'var(--spacing-3)' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 'var(--spacing-3)',
                marginBottom: 'var(--spacing-2)',
              }}
            >
              <h1
                style={{
                  fontSize: '24px',
                  fontWeight: 700,
                  color: 'var(--text-color-dark)',
                  margin: 0,
                  letterSpacing: '-0.03em',
                }}
              >
                Tasks
              </h1>
              <button
                type="button"
                onClick={() => setShowPriorityExplanations(!showPriorityExplanations)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-2)',
                  padding: 'var(--spacing-1) var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-color)',
                  backgroundColor: showPriorityExplanations ? 'var(--hover-bg)' : 'var(--secondary-bg)',
                  color: 'var(--text-color)',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                <HiInformationCircle style={{ fontSize: '16px' }} />
                {showPriorityExplanations ? 'Hide' : 'Show'} priority
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 'var(--spacing-3) var(--spacing-5)',
                padding: 'var(--spacing-2) var(--spacing-3)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--secondary-bg)',
                marginBottom: 'var(--spacing-3)',
                fontSize: '13px',
                color: 'var(--text-color)',
              }}
            >
              <span>
                <strong style={{ color: 'var(--text-color-dark)' }}>{stats.totalTasks}</strong> shown
              </span>
              <span style={{ color: 'var(--border-color)' }}>|</span>
              <span>
                <strong style={{ color: 'var(--text-color-dark)' }}>{stats.completedTasks}</strong>{' '}
                done
              </span>
              <span style={{ color: 'var(--border-color)' }}>|</span>
              <span>
                Focus <strong style={{ color: 'var(--text-color-dark)' }}>{stats.focusTasksCount}</strong>
              </span>
              <span style={{ color: 'var(--border-color)' }}>|</span>
              <span>
                Secondary{' '}
                <strong style={{ color: 'var(--text-color-dark)' }}>{stats.secondaryTasksCount}</strong>
              </span>
              <span style={{ marginLeft: 'auto', color: 'var(--text-color-light)' }}>
                Momentum{' '}
                <strong style={{ color: 'var(--text-color-dark)' }}>{momentumSummary.momentum_score}</strong>
                {momentumSummary.trend === 'up'
                  ? ' ↗'
                  : momentumSummary.trend === 'down'
                    ? ' ↘'
                    : ' →'}
                {mvdTasks.length > 0 ? ` · MVD: ${mvdTasks[0].title}` : ''}
              </span>
            </div>

            {nextTask && !nextTask.task.completed && !nextTask.blocked && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                style={{
                  padding: 'var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'rgba(35, 131, 226, 0.1)',
                  border: '1px solid rgba(35, 131, 226, 0.3)',
                  marginBottom: 'var(--spacing-3)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-3)',
                }}
              >
                <HiLightningBolt
                  style={{
                    fontSize: '22px',
                    color: 'var(--primary-color)',
                    flexShrink: 0,
                  }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '13px',
                      fontWeight: 600,
                      color: 'var(--text-color-dark)',
                    }}
                  >
                    Next: {nextTask.task.title}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-color-light)' }}>
                    {nextTask.explanation} · Score {nextTask.priorityScore.toFixed(1)}/100
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRequestStart(nextTask.task)}
                  style={{
                    padding: 'var(--spacing-2) var(--spacing-3)',
                    borderRadius: 'var(--radius-md)',
                    border: 'none',
                    backgroundColor: 'var(--primary-color)',
                    color: 'white',
                    fontSize: '13px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  Start
                </button>
              </motion.div>
            )}

            {isDayOverloaded && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                style={{
                  padding: 'var(--spacing-2) var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'rgba(251, 191, 36, 0.1)',
                  border: '1px solid rgba(251, 191, 36, 0.3)',
                  color: '#fbbf24',
                  fontSize: '13px',
                  marginBottom: 'var(--spacing-3)',
                }}
              >
                Heads up: your day looks overloaded — consider trimming focus work.
              </motion.div>
            )}

            {filterToolbar}
          </div>

          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <TaskManager
              focusTasks={focusTasks}
              secondaryTasks={secondaryTasks}
              otherTasks={otherTasks}
              onAddTask={addTask}
              onUpdateTask={updateTask}
              onDeleteTask={deleteTask}
              onToggleComplete={toggleTaskComplete}
              onStartFocusMode={handleRequestStart}
              onReorderTasks={reorderTasks}
              allPriorities={allPriorities}
              showPriorityExplanations={showPriorityExplanations}
              projects={projects}
              openTaskFormSignal={taskFormSignal}
              defaultProjectId={projectFilter}
              onCreateProject={createProject}
              onRenameProject={renameProject}
              onDeleteProject={deleteProject}
            />
          </div>
        </div>
      </div>

      {focusedTask && (
        <FocusMode
          task={focusedTask}
          onExit={() => setFocusedTask(null)}
          currentEnergy={currentEnergy}
          onComplete={(task) => {
            if (task?.id) dispatch({ type: 'SET_EXECUTION_STATE', payload: completeTask(task.id) });
            setFocusedTask(null);
          }}
        />
      )}

      {pendingTask && (
        <TaskStartModal
          task={pendingTask}
          onStart={handleBeginFocus}
          onDelay={handleDelayTask}
          onSkip={handleSkipTask}
          onClose={() => setPendingTask(null)}
        />
      )}
    </motion.div>
  );
};

export default TaskView;
