import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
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
import { getUserPriorityLabel, getPriorityBand, updateTaskInferences } from '../services/priorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { normalizeTaskFromDb, serializeTaskForDb, TASK_STATUS } from '../services/normalization';
import {
  buildTaskCompletionMetadata,
  captureEstimateMetadataForTask,
} from '../services/taskExecutionMetadata';
import { completeAllSubtasks, serializeSubtasks } from '../services/subtasks';
import { useAppState } from '../state/appState';
import { useToast } from '../contexts/ToastContext';
import { useDialog } from '../contexts/DialogContext';
import ProjectSettingsModal from '../components/ProjectSettingsModal';
import {
  buildProjectSummaryParts,
  serializeProjectForDb,
} from '../services/projectModel';
import {
  ProjectHeaderAccent,
  ProjectIconBadge,
  ProjectNavIndicator,
} from '../components/ProjectColorIndicator';
import { getProjectAccentStyle, resolveProjectColor } from '../services/projectColor';
import {
  UNASSIGNED_PROJECT_DROP_ID,
  getProjectDropId,
  parseProjectDropId,
  projectDropCollisionDetection,
} from '../services/taskProjectDrag';
import { completeTask, restoreTask, skipTask, startTask } from '../services/executionEngine';
import { filterTasksForScope, isTaskCompleted, localDateKey } from '../services/taskScope';
import {
  TASK_SORT_MODES,
  TASK_SORT_OPTIONS,
  loadTaskSortMode,
  normalizeTaskSortMode,
  saveTaskSortMode,
  sortTasksForList,
} from '../services/taskListOrdering';
import { usePersistedSplitWidth } from '../hooks/usePersistedSplitWidth';
import {
  buildTaskBehaviorUpdate,
  saveActionCue,
} from '../services/taskBehaviorEngine';
import { HiLightningBolt, HiPlus } from 'react-icons/hi';
import TaskItem from '../components/TaskItem';
import GlideSelect from '../components/GlideSelect';
import ProjectNavDropTarget from '../components/ProjectNavDropTarget';
import {
  trackProjectCreated,
  trackTaskCompleted,
  trackTaskCreated,
} from '../services/analytics';
import './TaskView.css';

const TaskView = () => {
  const [tasks, setTasks] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [focusedTask, setFocusedTask] = useState(null);
  const [pendingTask, setPendingTask] = useState(null);
  const [showPriorityExplanations, setShowPriorityExplanations] = useState(false);
  const [sortMode, setSortMode] = useState(() => loadTaskSortMode());

  const currentEnergy = useMemo(() => getCurrentEnergy(energyCheckIns), [energyCheckIns]);
  const { dispatch } = useAppState();
  const { show: showToast } = useToast();
  const { confirm } = useDialog();
  const [showArchivedProjects, setShowArchivedProjects] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();
  const [tagFilter, setTagFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [listScope, setListScope] = useState('inbox');
  const [todayKey, setTodayKey] = useState(() => localDateKey());
  const [taskFormSignal, setTaskFormSignal] = useState(0);
  const [addingProject, setAddingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);
  const [activeDragTaskId, setActiveDragTaskId] = useState(null);
  /** Locked overlay box from the source rect — prevents title/meta reflow while dragging. */
  const [activeDragRect, setActiveDragRect] = useState(null);
  const newProjectInputRef = useRef(null);
  const defaultsSeededRef = useRef(false);
  const updatingTasksRef = useRef(new Set());
  const inferenceRanRef = useRef('');
  const lastNextCueRef = useRef('');
  const dispatchRef = useRef(dispatch);
  const taskManagerRef = useRef(null);
  dispatchRef.current = dispatch;

  const { width: navWidth, beginResize: beginNavResize } = usePersistedSplitWidth('tasksNavWidth', {
    defaultValue: 168,
    min: 148,
    max: 280,
  });

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );

  const liveTasks = useMemo(
    () => tasks.filter((task) => !task.deleted),
    [tasks]
  );

  const scopedTasks = useMemo(
    () => filterTasksForScope(tasks, {
      scope: listScope,
      projectId: projectFilter,
      tagFilter,
      todayKey,
    }),
    [tasks, listScope, projectFilter, tagFilter, todayKey]
  );

  const activeTasks = useMemo(() => {
    if (listScope === 'completed' || listScope === 'deleted') return scopedTasks;
    return scopedTasks.filter((task) => !isTaskCompleted(task));
  }, [scopedTasks, listScope]);

  const completedTasks = useMemo(() => {
    if (listScope === 'completed' || listScope === 'deleted') return [];
    return scopedTasks.filter((task) => isTaskCompleted(task));
  }, [scopedTasks, listScope]);

  const allTags = useMemo(() => {
    const tagSet = new Set();
    liveTasks.forEach((t) => (t.tags || []).forEach((tag) => tagSet.add(tag)));
    return [...tagSet].sort();
  }, [liveTasks]);

  const { nextTask, nextTaskId, allPriorities, projects, recentSessions } = usePriorityEngine({
    tasks: liveTasks,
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
    const tick = () => setTodayKey(localDateKey());
    const id = window.setInterval(tick, 60000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (location.state?.openTaskForm) {
      setTaskFormSignal((n) => n + 1);
      navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: {} });
    }
  }, [location.state?.openTaskForm, location.pathname, location.search, navigate]);

  useEffect(() => {
    if (!addingProject) return undefined;
    newProjectInputRef.current?.focus();
    return undefined;
  }, [addingProject]);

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
            ...serializeProjectForDb({ name, priority: 'medium', schedulingPreference: 'flexible' }, currentUser.uid),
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
        .filter((t) => !t.deleted && t.status !== TASK_STATUS.COMPLETED && !t.completed)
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
        (t) => !t.deleted && t.status !== TASK_STATUS.COMPLETED && !t.completed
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

  const priorityById = useMemo(() => {
    const map = new Map();
    (allPriorities || []).forEach((p) => map.set(p.taskId, p));
    return map;
  }, [allPriorities]);

  const { focusTasks, secondaryTasks, otherTasks } = useMemo(() => {
    if (listScope === 'completed' || listScope === 'deleted') {
      return { focusTasks: activeTasks, secondaryTasks: [], otherTasks: [] };
    }

    const sortedTasks = sortTasksForList(activeTasks, sortMode, priorityById);
    return { focusTasks: sortedTasks, secondaryTasks: [], otherTasks: [] };
  }, [activeTasks, listScope, sortMode, priorityById]);

  const handleSortModeChange = (nextMode) => {
    const mode = normalizeTaskSortMode(nextMode);
    setSortMode(mode);
    saveTaskSortMode(mode);
  };

  const createProject = async (name) => {
    if (!currentUser) return null;
    const ref = await addDoc(collection(db, 'projects'), {
      ...serializeProjectForDb({ name, priority: 'medium', schedulingPreference: 'flexible' }, currentUser.uid),
      createdAt: new Date().toISOString(),
    });
    trackProjectCreated({ source: 'user' });
    return ref.id;
  };

  const resetProjectComposer = () => {
    setAddingProject(false);
    setNewProjectName('');
    setCreatingProject(false);
  };

  const handleCreateProjectFromNav = async (event) => {
    event?.preventDefault?.();
    const name = newProjectName.trim();
    if (!name || creatingProject) return;
    try {
      setCreatingProject(true);
      const id = await createProject(name);
      resetProjectComposer();
      if (id) {
        setListScope('project');
        setProjectFilter(id);
        showToast('Project created', { sound: false, duration: 2200 });
      }
    } catch (error) {
      console.error('Error creating project:', error);
      setCreatingProject(false);
      showToast('Could not create project', { sound: false, duration: 2200 });
    }
  };

  const updateProject = async (projectId, updates) => {
    if (!currentUser || !projectId) return;
    const payload = serializeProjectForDb(updates, currentUser.uid);
    await updateDoc(doc(db, 'projects', projectId), payload);
  };

  const archiveProject = async (projectId) => {
    if (!currentUser || !projectId) return;
    const confirmed = await confirm({
      title: 'Archive project?',
      message: 'The project will be hidden from your active list. Tasks and history are preserved.',
      confirmLabel: 'Archive project',
    });
    if (!confirmed) return;
    await updateDoc(doc(db, 'projects', projectId), {
      archived: true,
      updatedAt: new Date().toISOString(),
    });
    if (projectFilter === projectId) {
      setProjectFilter('');
      setListScope('inbox');
    }
    setEditingProjectId(null);
    showToast('Project archived', { sound: false, duration: 2200 });
  };

  const restoreProject = async (projectId) => {
    if (!currentUser || !projectId) return;
    await updateDoc(doc(db, 'projects', projectId), {
      archived: false,
      updatedAt: new Date().toISOString(),
    });
    showToast('Project restored', { sound: false, duration: 2200 });
  };


  const deleteProject = async (projectId) => {
    if (!currentUser || !projectId) return;
    const confirmed = await confirm({
      title: 'Delete project?',
      message: 'Tasks will stay but lose project assignment.',
      confirmLabel: 'Delete project',
    });
    if (!confirmed) return;
    const relatedTasks = tasks.filter((task) => task.projectId === projectId);
    await Promise.all(
      relatedTasks.map((task) => updateDoc(doc(db, 'tasks', task.id), {
        projectId: null,
        updatedAt: new Date().toISOString(),
      }))
    );
    await deleteDoc(doc(db, 'projects', projectId));
    if (projectFilter === projectId) {
      setProjectFilter('');
      setListScope('inbox');
    }
    setEditingProjectId(null);
  };

  const reorderTasks = async (orderedTaskIds) => {
    if (!currentUser) return;
    // Dragging always becomes the user's custom order, even if a criterion was selected.
    if (sortMode !== TASK_SORT_MODES.MANUAL) {
      handleSortModeChange(TASK_SORT_MODES.MANUAL);
    }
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

      const maxSortOrder = tasks.reduce((max, task) => {
        if (task.deleted || isTaskCompleted(task)) return max;
        const order = Number(task.sortOrder);
        return Number.isFinite(order) ? Math.max(max, order) : max;
      }, -1);

      const docRef = await addDoc(collection(db, 'tasks'), {
        ...serializeTaskForDb({
          ...taskData,
          ...estimateMeta,
          sortOrder: maxSortOrder + 1,
          status: TASK_STATUS.PENDING,
        }, currentUser.uid),
      });
      trackTaskCreated({
        has_due_date: Boolean(taskData.deadline || taskData.hardDeadline || taskData.softDeadline),
        has_project: Boolean(taskData.projectId),
        has_priority: taskData.priority != null && taskData.priority !== '',
        source: taskData.rawInput ? 'capture' : 'form',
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
      const existing = tasks.find((task) => task.id === taskId);
      if (existing?.deleted) {
        await deleteDoc(doc(db, 'tasks', taskId));
        return;
      }
      const now = new Date().toISOString();
      await updateDoc(doc(db, 'tasks', taskId), {
        deleted: true,
        deletedAt: now,
        updatedAt: now,
      });
    } catch (error) {
      console.error('Error deleting task: ', error);
    }
  };

  const restoreDeletedTask = async (taskId) => {
    if (!currentUser) return;
    try {
      await updateDoc(doc(db, 'tasks', taskId), {
        deleted: false,
        deletedAt: null,
        updatedAt: new Date().toISOString(),
      });
      showToast('Task restored', { sound: false, duration: 2200 });
    } catch (error) {
      console.error('Error restoring task: ', error);
    }
  };

  const handleTaskDelete = async (taskId, options = {}) => {
    const existing = tasks.find((task) => task.id === taskId);
    if (existing?.deleted) {
      if (!options.alreadyConfirmed) {
        const confirmed = await confirm({
          title: 'Delete forever?',
          message: 'This task will be permanently removed.',
          confirmLabel: 'Delete forever',
        });
        if (!confirmed) return;
      }
      try {
        await deleteDoc(doc(db, 'tasks', taskId));
      } catch (error) {
        console.error('Error permanently deleting task: ', error);
      }
      return;
    }
    await deleteTask(taskId);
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
    if (completed && !task.completed) {
      trackTaskCompleted();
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
    return [...projects.values()]
      .filter((p) => showArchivedProjects || !p.archived)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [projects, showArchivedProjects]);

  const archivedProjectCount = useMemo(() => {
    if (!(projects instanceof Map)) return 0;
    return [...projects.values()].filter((p) => p.archived).length;
  }, [projects]);

  const selectedProject = useMemo(() => {
    if (listScope !== 'project' || !projectFilter || !(projects instanceof Map)) return null;
    return projects.get(projectFilter) || null;
  }, [listScope, projectFilter, projects]);

  const selectedProjectSummary = useMemo(
    () => buildProjectSummaryParts(selectedProject),
    [selectedProject]
  );

  const editingProject = editingProjectId && projects instanceof Map
    ? projects.get(editingProjectId)
    : null;

  const activeDragTask = useMemo(
    () => (activeDragTaskId ? tasks.find((task) => task.id === activeDragTaskId) : null),
    [activeDragTaskId, tasks],
  );

  const assignTaskToProject = async (taskId, nextProjectId) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;

    const currentProjectId = task.projectId || null;
    if (currentProjectId === nextProjectId) return;

    await updateTaskFields(taskId, { projectId: nextProjectId });

    const nextName = nextProjectId && projects instanceof Map
      ? (projects.get(nextProjectId)?.name || 'Untitled')
      : null;
    showToast(nextName ? `Moved to ${nextName}` : 'Removed from project', {
      sound: false,
      duration: 2200,
    });
  };

  const handleWorkspaceDragStart = (event) => {
    setActiveDragTaskId(String(event.active.id));
    const initial = event.active.rect?.current?.initial;
    // Lock width only — height follows mirrored content so nothing clips.
    if (initial && Number.isFinite(initial.width) && initial.width > 0) {
      setActiveDragRect({ width: Math.round(initial.width) });
    } else {
      const id = String(event.active.id).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const node = document.querySelector(`[data-task-id="${id}"]`);
      const box = node?.getBoundingClientRect();
      setActiveDragRect(box ? { width: Math.round(box.width) } : null);
    }
  };

  const handleWorkspaceDragCancel = () => {
    setActiveDragTaskId(null);
    setActiveDragRect(null);
  };

  const handleWorkspaceDragEnd = async (event) => {
    const { active, over } = event;
    setActiveDragTaskId(null);
    setActiveDragRect(null);
    if (!over) return;

    const nextProjectId = parseProjectDropId(over.id);
    if (nextProjectId !== undefined) {
      const target = projectList.find((p) => p.id === nextProjectId);
      if (nextProjectId && target?.archived) return;
      await assignTaskToProject(String(active.id), nextProjectId);
      return;
    }

    await taskManagerRef.current?.handleSortableDragEnd?.(event);
  };

  const selectInbox = () => {
    setListScope('inbox');
    setProjectFilter('');
  };

  const selectToday = () => {
    setListScope('today');
    setProjectFilter('');
  };

  const selectCompleted = () => {
    setListScope('completed');
    setProjectFilter('');
  };

  const selectDeleted = () => {
    setListScope('deleted');
    setProjectFilter('');
  };

  const selectProject = (projectId) => {
    setListScope('project');
    setProjectFilter(projectId);
  };

  const workspaceTitle = selectedProject
    ? (selectedProject.name || 'Untitled')
    : listScope === 'today'
      ? 'Today'
      : listScope === 'completed'
        ? 'Completed'
        : listScope === 'deleted'
          ? 'Deleted'
          : 'Tasks';

  const workspaceSubtitle = listScope === 'today'
    ? new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    : listScope === 'completed'
      ? 'Finished tasks from every project'
      : listScope === 'deleted'
        ? 'Restore a task or delete it forever'
        : null;

  const listEmptyCopy = listScope === 'today'
    ? 'Nothing due today.'
    : listScope === 'completed'
      ? 'No completed tasks yet.'
      : listScope === 'deleted'
        ? 'Deleted is empty.'
        : 'Nothing here yet. Type above and press Enter to capture your first task.';

  return (
    <DndContext
      sensors={dndSensors}
      collisionDetection={projectDropCollisionDetection}
      onDragStart={handleWorkspaceDragStart}
      onDragEnd={handleWorkspaceDragEnd}
      onDragCancel={handleWorkspaceDragCancel}
    >
    <div
      className="task-workspace page-shell"
      style={{ '--tasks-nav-width': `${navWidth}px` }}
    >
      <aside className="zen-project-nav" style={{ width: navWidth, flexBasis: navWidth }} data-coachmark="tasks-projects">
        <ProjectNavDropTarget
          dropId={UNASSIGNED_PROJECT_DROP_ID}
          className={`zen-project-nav__item${listScope === 'inbox' ? ' zen-project-nav__item--active' : ''}`}
          onClick={selectInbox}
          title="Drop a task here to remove it from a project"
        >
          Tasks
        </ProjectNavDropTarget>
        <button
          type="button"
          className={`zen-project-nav__item${listScope === 'today' ? ' zen-project-nav__item--active' : ''}`}
          onClick={selectToday}
        >
          Today
        </button>
        <h2 className="zen-project-nav__heading">
          <span className="zen-project-nav__heading-title">Projects</span>
          <span className="zen-project-nav__heading-rule" aria-hidden="true" />
        </h2>
        {projectList.map((p) => {
          const accentStyle = resolveProjectColor(p) ? getProjectAccentStyle(p.color) : undefined;
          return (
          <ProjectNavDropTarget
            key={p.id}
            dropId={getProjectDropId(p.id)}
            disabled={Boolean(p.archived)}
            className={`zen-project-nav__item zen-project-nav__item--colored${listScope === 'project' && projectFilter === p.id ? ' zen-project-nav__item--active' : ''}${p.archived ? ' zen-project-nav__item--archived' : ''}`}
            style={accentStyle}
            onClick={() => selectProject(p.id)}
            title={p.archived ? 'Restore this project before adding tasks' : `Drop a task to move it to ${p.name || 'Untitled'}`}
          >
            <ProjectNavIndicator project={p} />
            <span className="project-color-label__text">{p.name || 'Untitled'}</span>
          </ProjectNavDropTarget>
          );
        })}
        {archivedProjectCount > 0 && (
          <button
            type="button"
            className="zen-project-nav__item zen-project-nav__item--toggle"
            onClick={() => setShowArchivedProjects((v) => !v)}
          >
            {showArchivedProjects ? 'Hide archived' : `Show archived (${archivedProjectCount})`}
          </button>
        )}
        {addingProject ? (
          <form className="zen-project-nav__composer" onSubmit={handleCreateProjectFromNav}>
            <input
              ref={newProjectInputRef}
              type="text"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  resetProjectComposer();
                }
              }}
              placeholder="Project name"
              aria-label="New project name"
              className="zen-project-nav__composer-input"
              maxLength={80}
              disabled={creatingProject}
            />
            <div className="zen-project-nav__composer-actions">
              <button
                type="submit"
                className="btn btn-primary btn-sm zen-project-nav__composer-submit"
                disabled={creatingProject || !newProjectName.trim()}
              >
                Add
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={resetProjectComposer}
                disabled={creatingProject}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="zen-project-nav__item zen-project-nav__add"
            onClick={() => setAddingProject(true)}
          >
            <HiPlus className="zen-project-nav__add-icon" aria-hidden="true" />
            Add project
          </button>
        )}
        {listScope === 'project' && projectFilter && (
          <div className="zen-project-nav__actions">
            <button
              type="button"
              className="zen-project-nav__item"
              onClick={() => setEditingProjectId(projectFilter)}
            >
              Edit project
            </button>
            {selectedProject?.archived && (
              <button
                type="button"
                className="zen-project-nav__item"
                onClick={() => restoreProject(projectFilter)}
              >
                Restore
              </button>
            )}
          </div>
        )}
        <h2 className="zen-project-nav__heading zen-project-nav__heading--footer">
          <span className="zen-project-nav__heading-title">Archive</span>
          <span className="zen-project-nav__heading-rule" aria-hidden="true" />
        </h2>
        <button
          type="button"
          className={`zen-project-nav__item${listScope === 'completed' ? ' zen-project-nav__item--active' : ''}`}
          onClick={selectCompleted}
        >
          Completed
        </button>
        <button
          type="button"
          className={`zen-project-nav__item${listScope === 'deleted' ? ' zen-project-nav__item--active' : ''}`}
          onClick={selectDeleted}
        >
          Deleted
        </button>
      </aside>
      <div
        className="zen-split-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize projects sidebar"
        onPointerDown={beginNavResize}
      />

      <div className="task-workspace__main">
        <header className="task-workspace__header">
          <ProjectHeaderAccent project={selectedProject} className="task-workspace__heading">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--spacing-3)', minWidth: 0 }}>
              {selectedProject && <ProjectIconBadge project={selectedProject} size="lg" />}
              <div style={{ minWidth: 0 }}>
                <h1 className="task-workspace__title">
                  {workspaceTitle}
                </h1>
                {workspaceSubtitle && (
                  <p className="task-workspace__project-meta">{workspaceSubtitle}</p>
                )}
                {selectedProject && selectedProjectSummary.length > 0 && (
                  <p className="task-workspace__project-meta">
                    {selectedProjectSummary.join(' · ')}
                  </p>
                )}
                {selectedProject?.description && (
                  <p className="task-workspace__project-description">{selectedProject.description}</p>
                )}
              </div>
            </div>
          </ProjectHeaderAccent>
          <button
            type="button"
            onClick={() => setShowPriorityExplanations(!showPriorityExplanations)}
            className="btn btn-ghost btn-sm"
          >
            {showPriorityExplanations ? 'Hide priority' : 'Show priority'}
          </button>
        </header>

        {listScope !== 'completed' && listScope !== 'deleted' && nextTask && !nextTask.task.completed && !nextTask.blocked && (
          <div className="task-workspace__recommendation">
            <HiLightningBolt className="icon icon-lg" style={{ color: 'var(--primary-color)', flexShrink: 0 }} />
            <div className="task-workspace__recommendation-body">
              <div className="task-workspace__recommendation-title">
                Start with: {nextTask.task.title}
              </div>
              <div className="task-workspace__recommendation-meta">
                {nextTask.explanation} · {getUserPriorityLabel(nextTask.task.priority)}
                {showPriorityExplanations && Number.isFinite(nextTask.priorityScore) && (
                  <> · {getPriorityBand(nextTask.priorityScore)}</>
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
          </div>
        )}

        {listScope !== 'completed' && listScope !== 'deleted' && (
          <div className="task-workspace__filters">
            <GlideSelect
              className="task-workspace__filter-select"
              ariaLabel="Sort tasks"
              size="sm"
              value={sortMode}
              options={TASK_SORT_OPTIONS.map((option) => ({
                value: option.id,
                label: option.label,
              }))}
              onChange={(next) => handleSortModeChange(next)}
              rememberPosition
            />
            {allTags.length > 0 && (
              <GlideSelect
                className="task-workspace__filter-select"
                ariaLabel="Filter by tag"
                size="sm"
                value={tagFilter}
                options={[
                  { value: '', label: 'All tags' },
                  ...allTags.map((t) => ({ value: t, label: t })),
                ]}
                onChange={(next) => setTagFilter(next)}
                rememberPosition
              />
            )}
          </div>
        )}

        <TaskManager
          ref={taskManagerRef}
          focusTasks={focusTasks}
          secondaryTasks={secondaryTasks}
          otherTasks={otherTasks}
          completedTasks={completedTasks}
          onAddTask={addTask}
          onUpdateTask={updateTask}
          onDeleteTask={handleTaskDelete}
          onRestoreTask={restoreDeletedTask}
          onToggleComplete={toggleTaskComplete}
          onStartFocusMode={handleRequestStart}
          onUpdateTaskFields={updateTaskFields}
          onReorderTasks={listScope === 'completed' || listScope === 'deleted' ? undefined : reorderTasks}
          allPriorities={allPriorities}
          showPriorityExplanations={showPriorityExplanations}
          projects={projects}
          openTaskFormSignal={taskFormSignal}
          defaultProjectId={listScope === 'project' ? projectFilter : ''}
          onCreateProject={createProject}
          taskCatalog={tasks}
          listKind={listScope === 'completed' || listScope === 'deleted' ? listScope : 'open'}
          hideCapture={listScope === 'completed' || listScope === 'deleted'}
          emptyCopy={listEmptyCopy}
          showProjectMeta={listScope !== 'project'}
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

            if (completed && !task.completed) {
              trackTaskCompleted();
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

      <ProjectSettingsModal
        open={Boolean(editingProject)}
        project={editingProject}
        onClose={() => setEditingProjectId(null)}
        onSave={async (updates) => {
          if (!editingProjectId) return;
          await updateProject(editingProjectId, updates);
          showToast('Project settings saved', { sound: false, duration: 2200 });
        }}
        onArchive={async () => {
          if (!editingProjectId) return;
          await archiveProject(editingProjectId);
        }}
        onDelete={async () => {
          if (!editingProjectId) return;
          await deleteProject(editingProjectId);
        }}
      />
    </div>
    <DragOverlay dropAnimation={null}>
      {activeDragTask ? (
        <div
          className="task-drag-overlay-shell"
          style={{
            width: activeDragRect?.width ? `${activeDragRect.width}px` : undefined,
          }}
        >
          <TaskItem
            task={activeDragTask}
            projects={projects}
            showProjectMeta={!projectFilter}
            isDragOverlay
            isSelected={false}
          />
        </div>
      ) : null}
    </DragOverlay>
    </DndContext>
  );
};

export default TaskView;
