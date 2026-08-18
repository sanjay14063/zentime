import { motion } from 'framer-motion';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { db, auth } from '../firebase/config';
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  orderBy,
  getDocs,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import TaskManager from '../components/TaskManager';
import FocusMode from '../components/FocusMode';
import TaskStartModal from '../components/TaskStartModal';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getPriorityLabel, getUserPriorityLabel, updateTaskInferences } from '../services/priorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { normalizeTaskFromDb, serializeTaskForDb, TASK_STATUS } from '../services/normalization';
import {
  buildTaskCompletionMetadata,
  captureEstimateMetadataForTask,
} from '../services/taskExecutionMetadata';
import { completeAllSubtasks, serializeSubtasks } from '../services/subtasks';
import { useAppState } from '../state/appState';
import { useToast } from '../contexts/ToastContext';
import { completeTask, restoreTask, skipTask, startTask } from '../services/executionEngine';
import {
  buildTaskBehaviorUpdate,
  saveActionCue,
} from '../services/taskBehaviorEngine';
import { HiLightningBolt } from 'react-icons/hi';
import './TaskView.css';

const TaskView = () => {
  const [tasks, setTasks] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [focusedTask, setFocusedTask] = useState(null);
  const [pendingTask, setPendingTask] = useState(null);
  const [showPriorityExplanations, setShowPriorityExplanations] = useState(false);

  const currentEnergy = useMemo(() => getCurrentEnergy(energyCheckIns), [energyCheckIns]);
  const { dispatch } = useAppState();
  const { show: showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [tagFilter, setTagFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [taskFormSignal, setTaskFormSignal] = useState(0);
  const defaultsSeededRef = useRef(false);
  const updatingTasksRef = useRef(new Set());
  const inferenceRanRef = useRef('');
  const lastNextCueRef = useRef('');
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;

  const filteredByScope = useMemo(() => {
    return tasks.filter((t) => {
      if (projectFilter && t.projectId !== projectFilter) return false;
      if (tagFilter && !(t.tags || []).includes(tagFilter)) return false;
      return true;
    });
  }, [tasks, tagFilter, projectFilter]);

  const activeTasks = useMemo(
    () => filteredByScope.filter((t) => !t.completed && t.status !== TASK_STATUS.COMPLETED),
    [filteredByScope]
  );

  const completedTasks = useMemo(
    () => filteredByScope.filter((t) => t.completed || t.status === TASK_STATUS.COMPLETED),
    [filteredByScope]
  );

  const allTags = useMemo(() => {
    const tagSet = new Set();
    tasks.forEach((t) => (t.tags || []).forEach((tag) => tagSet.add(tag)));
    return [...tagSet].sort();
  }, [tasks]);

  const { nextTask, nextTaskId, allPriorities, projects, recentSessions } = usePriorityEngine({
    tasks,
    currentEnergy,
  });

  const nextFocusTask = useMemo(() => {
    const currentId = focusedTask?.id || null;
    const fromRecommendation = nextTask?.task && nextTask.task.id !== currentId && !nextTask.blocked
      ? nextTask.task
      : null;
    if (fromRecommendation) return fromRecommendation;

    const candidate = allPriorities
      .filter((item) => !item.blocked && item.taskId !== currentId)
      .map((item) => tasks.find((task) => task.id === item.taskId))
      .find((task) => task && !task.completed && task.status !== TASK_STATUS.COMPLETED);
    return candidate || null;
  }, [allPriorities, focusedTask?.id, nextTask, tasks]);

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
        const fetchedTasks = snapshot.docs
          .map((docSnap) => normalizeTaskFromDb({ id: docSnap.id, ...docSnap.data() }))
          .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        setTasks(fetchedTasks);
      });
      return () => unsubscribeSnapshot();
    }
    setTasks([]);
    return undefined;
  }, [currentUser]);

  const tasksInferenceSig = useMemo(
    () =>
      tasks
        .filter((t) => t.status !== TASK_STATUS.COMPLETED && !t.completed)
        .map((t) => `${t.id}:${Math.round(t.priorityScore || 0)}:${t.priority ?? 3}`)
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
          setEnergyCheckIns(snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })));
        },
        (error) => {
          if (error.code === 'failed-precondition') {
            if (unsubscribeMain) unsubscribeMain();
            const fallbackQuery = query(checkInsRef, where('userId', '==', currentUser.uid));
            unsubscribeFallback = onSnapshot(fallbackQuery, (snapshot) => {
              setEnergyCheckIns(
                snapshot.docs
                  .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
                  .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
              );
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

  const { focusTasks, secondaryTasks, otherTasks } = useMemo(() => {
    if (!allPriorities || allPriorities.length === 0) {
      return { focusTasks: activeTasks, secondaryTasks: [], otherTasks: [] };
    }

    const priorityMap = new Map();
    allPriorities.forEach((p) => priorityMap.set(p.taskId, p));

    const sortedTasks = [...activeTasks].sort((a, b) => {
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

    return {
      focusTasks: sortedTasks.slice(0, 3),
      secondaryTasks: sortedTasks.slice(3, 5),
      otherTasks: sortedTasks.slice(5),
    };
  }, [activeTasks, allPriorities]);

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
      const estimateMeta = Number.isFinite(Number(taskData.estimatedDuration))
        && (taskData.durationSource === 'USER' || !taskData.durationSource)
        ? {
          estimateSource: 'USER',
          estimateConfidence: taskData.durationConfidence ?? 'HIGH',
        }
        : captureEstimateMetadataForTask(taskData);

      const docRef = await addDoc(collection(db, 'tasks'), {
        ...serializeTaskForDb({
          ...taskData,
          ...estimateMeta,
          status: TASK_STATUS.PENDING,
        }, currentUser.uid),
      });
      return docRef.id;
    } catch (error) {
      console.error('Error adding task: ', error);
      return null;
    }
  };

  const updateTaskFields = async (taskId, fields) => {
    if (!currentUser) return;
    try {
      await updateDoc(doc(db, 'tasks', taskId), {
        ...fields,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Error updating task fields: ', error);
      throw error;
    }
  };

  const updateTask = async (taskId, updates) => {
    if (!currentUser) return;
    try {
      const taskRef = doc(db, 'tasks', taskId);
      const existing = tasks.find((task) => task.id === taskId) || {};
      await updateDoc(taskRef, serializeTaskForDb({ ...existing, ...updates, id: taskId }, currentUser.uid));
    } catch (error) {
      console.error('Error updating task: ', error);
    }
  };

  const deleteTask = async (taskId) => {
    if (!currentUser) return;
    try {
      await deleteDoc(doc(db, 'tasks', taskId));
    } catch (error) {
      console.error('Error deleting task: ', error);
    }
  };

  const setTaskCompletion = async (taskId, completed) => {
    if (!currentUser) return;
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;

    const completionMeta = buildTaskCompletionMetadata(task, { completed });
    const engineState = completed ? completeTask(taskId) : restoreTask(taskId);
    dispatchRef.current({ type: 'SET_EXECUTION_STATE', payload: engineState });

    const taskRef = doc(db, 'tasks', taskId);
    const payload = { ...completionMeta };
    if (completed && task.subtasks?.length) {
      payload.subtasks = serializeSubtasks(completeAllSubtasks(task.subtasks));
    }
    await updateDoc(taskRef, payload);
  };

  const toggleTaskComplete = async (taskId, options = {}) => {
    if (!currentUser) return;
    try {
      const taskToToggle = tasks.find((task) => task.id === taskId);
      if (!taskToToggle) return;

      const willComplete = !taskToToggle.completed;
      await setTaskCompletion(taskId, willComplete);

      if (options.silent) return;

      if (willComplete) {
        showToast('Task completed', {
          sound: true,
          duration: 5000,
          action: {
            label: 'Undo',
            onClick: () => setTaskCompletion(taskId, false),
          },
        });
      } else {
        showToast('Task restored', { sound: false, duration: 2200 });
      }
    } catch (error) {
      console.error('Error toggling task complete: ', error);
    }
  };

  const handleRequestStart = (task) => {
    setPendingTask(task);
  };

  const handleBeginFocus = async (taskId) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    saveActionCue({ type: 'current', label: task.title });
    dispatch({ type: 'SET_ACTION_CUE', payload: { type: 'current', label: task.title } });
    dispatch({ type: 'SET_EXECUTION_STATE', payload: startTask(task.id) });
    setPendingTask(null);
    setFocusedTask(task);
    showToast(`Focus started: ${task.title}`, { soundEvent: 'timer_start', duration: 1800 });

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

  const projectList = useMemo(() => {
    if (!(projects instanceof Map)) return [];
    return [...projects.values()].sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''))
    );
  }, [projects]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25 }}
      className="task-workspace page-shell"
    >
      <aside className="zen-project-nav">
        <div className="metadata-label" style={{ padding: '0 var(--spacing-2)', marginBottom: 'var(--spacing-1)' }}>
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
          </button>
        ))}
        {projectFilter && (
          <div style={{ marginTop: 'var(--spacing-2)', paddingTop: 'var(--spacing-2)', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <button
              type="button"
              className="zen-project-nav__item"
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
              className="zen-project-nav__item"
              style={{ color: 'var(--danger-color)' }}
              onClick={() => deleteProject(projectFilter)}
            >
              Delete
            </button>
          </div>
        )}
      </aside>

      <div className="task-workspace__main">
        <header className="task-workspace__header">
          <h1 className="task-workspace__title">Tasks</h1>
          <button
            type="button"
            onClick={() => setShowPriorityExplanations(!showPriorityExplanations)}
            className="btn btn-ghost btn-sm"
          >
            {showPriorityExplanations ? 'Hide priority' : 'Show priority'}
          </button>
        </header>

        {nextTask && !nextTask.task.completed && !nextTask.blocked && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="task-workspace__recommendation"
          >
            <HiLightningBolt className="icon icon-lg" style={{ color: 'var(--primary-color)', flexShrink: 0 }} />
            <div className="task-workspace__recommendation-body">
              <div className="task-workspace__recommendation-title">
                Start with: {nextTask.task.title}
              </div>
              <div className="task-workspace__recommendation-meta">
                {nextTask.explanation} · {getUserPriorityLabel(nextTask.task.priority)}
                {showPriorityExplanations && Number.isFinite(nextTask.priorityScore) && (
                  <> · Score {Math.round(nextTask.priorityScore)}</>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleRequestStart(nextTask.task)}
              className="btn btn-primary btn-sm"
            >
              Begin focus
            </button>
          </motion.div>
        )}

        {allTags.length > 0 && (
          <div className="task-workspace__filters">
            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              aria-label="Filter by tag"
              className="task-workspace__filter-select"
            >
              <option value="">All tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        )}

        <TaskManager
          focusTasks={focusTasks}
          secondaryTasks={secondaryTasks}
          otherTasks={otherTasks}
          completedTasks={completedTasks}
          onAddTask={addTask}
          onUpdateTask={updateTask}
          onDeleteTask={deleteTask}
          onToggleComplete={toggleTaskComplete}
          onStartFocusMode={handleRequestStart}
          onUpdateTaskFields={updateTaskFields}
          onReorderTasks={reorderTasks}
          allPriorities={allPriorities}
          showPriorityExplanations={showPriorityExplanations}
          projects={projects}
          openTaskFormSignal={taskFormSignal}
          defaultProjectId={projectFilter}
          onCreateProject={createProject}
        />
      </div>

      {focusedTask && (
        <FocusMode
          task={focusedTask}
          onExit={() => setFocusedTask(null)}
          currentEnergy={currentEnergy}
          nextTask={nextFocusTask}
          onComplete={async (task, options = {}) => {
            if (!task?.id) return;
            const completed = task.sessionOutcome !== 'partial';
            dispatch({
              type: 'SET_EXECUTION_STATE',
              payload: completed ? completeTask(task.id) : skipTask(task.id),
            });

            await updateDoc(doc(db, 'tasks', task.id), {
              ...buildTaskBehaviorUpdate(task, completed ? 'complete' : 'delay', completed ? {} : { delayMinutes: 15 }),
              ...buildTaskCompletionMetadata(task, { completed }),
              ...(completed && task.subtasks?.length
                ? { subtasks: serializeSubtasks(completeAllSubtasks(task.subtasks)) }
                : {}),
            });

            if (completed) {
              showToast('Task complete', {
                sound: true,
                duration: 5000,
                action: {
                  label: 'Undo',
                  onClick: () => setTaskCompletion(task.id, false),
                },
              });
            } else {
              showToast('Progress saved', { sound: false, duration: 2200 });
            }

            if (options.continueNext && nextFocusTask) {
              saveActionCue({ type: 'current', label: nextFocusTask.title });
              dispatch({ type: 'SET_ACTION_CUE', payload: { type: 'current', label: nextFocusTask.title } });
              dispatch({ type: 'SET_EXECUTION_STATE', payload: startTask(nextFocusTask.id) });
              setFocusedTask(nextFocusTask);
              await updateDoc(doc(db, 'tasks', nextFocusTask.id), buildTaskBehaviorUpdate(nextFocusTask, 'start'));
              showToast(`Next up: ${nextFocusTask.title}`, { soundEvent: 'timer_start', duration: 1800 });
            } else {
              setFocusedTask(null);
            }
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
