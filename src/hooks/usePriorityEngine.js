/**
 * React Hook for Priority Engine — stable memoization, no render storms.
 */

import { useState, useEffect, useMemo, useRef } from 'react';
import {
  calculatePriority,
  getNextBestTask,
  updateTaskInferences,
} from '../services/priorityEngine';
import { computeProjectBlocking, enrichTasksWithBlocking } from '../services/executionOrdering';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { normalizeTaskFromDb, TASK_STATUS } from '../services/normalization';
import { normalizeProjectFromDb } from '../services/projectModel';
import { parseSessionDate } from '../services/focusSessionRecord';

const EMPTY_SESSION_HISTORY = { sessions: [], loaded: false, fromCache: true };

const tasksSignature = (tasks) =>
  tasks
    .map(
      (t) =>
        `${t.id}:${t.completed ? 1 : 0}:${t.status}:${t.projectId || ''}:${t.sortOrder ?? ''}:${t.priority ?? ''}:${t.deadline || ''}:${t.difficulty || ''}:${t.priorityScore ?? ''}`
    )
    .join('|');

const projectsSignature = (projects) => {
  if (!(projects instanceof Map)) return '';
  return [...projects.entries()]
    .map(([id, p]) =>
      `${id}:${p.executionMode || 'independent'}:${p.name || ''}:${p.priority || 'medium'}:${p.deadline || ''}:${p.archived ? 1 : 0}:${p.schedulingPreference || 'flexible'}`
    )
    .sort()
    .join('|');
};

export const usePriorityEngine = (options = {}) => {
  const {
    tasks: providedTasks,
    currentEnergy = 'medium',
    priorityWeights = {},
  } = options;

  const [tasks, setTasks] = useState(providedTasks || []);
  const [projects, setProjects] = useState(new Map());
  const [recentSessions, setRecentSessions] = useState([]);
  /** Every session row from the same listener; `recentSessions` is its last-7-days slice. */
  const [sessionHistory, setSessionHistory] = useState(EMPTY_SESSION_HISTORY);
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(!providedTasks);

  const priorityWeightsRef = useRef(priorityWeights);
  priorityWeightsRef.current = priorityWeights;

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  const hasProvidedTasks = providedTasks != null;
  const providedSignature = hasProvidedTasks ? tasksSignature(providedTasks) : '';

  useEffect(() => {
    if (!hasProvidedTasks) return;
    setTasks(providedTasks);
    setLoading(false);
  }, [providedSignature, hasProvidedTasks]);

  useEffect(() => {
    const uid = currentUser?.uid;
    if (!hasProvidedTasks) {
      setTasks([]);
      setLoading(Boolean(uid));
    }
    setProjects(new Map());
    setRecentSessions([]);
    setSessionHistory(EMPTY_SESSION_HISTORY);
    if (!uid) {
      return undefined;
    }

    const unsubs = [];
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    unsubs.push(
      onSnapshot(
        query(collection(db, 'projects'), where('userId', '==', uid)),
        (snapshot) => {
          const projectsMap = new Map();
          snapshot.docs.forEach((d) => {
            projectsMap.set(d.id, normalizeProjectFromDb({ id: d.id, ...d.data() }));
          });
          setProjects(projectsMap);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'pomodoro_sessions'), where('userId', '==', uid)),
        (snapshot) => {
          const all = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
          setSessionHistory({ sessions: all, loaded: true, fromCache: snapshot.metadata.fromCache });
          const recent = all
            .filter((session) => {
              const date = parseSessionDate(session.createdAt)
                || parseSessionDate(session.completedAt)
                || parseSessionDate(session.startedAt);
              return date && date >= sevenDaysAgo;
            });
          setRecentSessions(recent);
        }
      )
    );

    if (!hasProvidedTasks) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'tasks'), where('userId', '==', uid)),
          (snapshot) => {
            setTasks(
              snapshot.docs.map((doc) =>
                normalizeTaskFromDb({ id: doc.id, ...doc.data() })
              )
            );
            setLoading(false);
          }
        )
      );
    }

    return () => unsubs.forEach((u) => u());
  }, [currentUser?.uid, hasProvidedTasks]);

  const taskSig = useMemo(() => tasksSignature(tasks), [tasks]);
  const projectSig = useMemo(() => projectsSignature(projects), [projects]);
  const sessionSig = useMemo(
    () => recentSessions.map((s) => `${s.id}:${s.completed ? 1 : 0}`).join('|'),
    [recentSessions]
  );

  const context = useMemo(() => {
    let projectsMap = projects;
    if (!(projects instanceof Map)) {
      projectsMap = new Map();
    }

    const incomplete = tasks.filter(
      (t) => !t.deleted && t.status !== TASK_STATUS.COMPLETED && !t.completed
    );
    const blockingMeta = computeProjectBlocking(incomplete, projectsMap);

    return {
      currentEnergy,
      currentTime: new Date(),
      projects: projectsMap,
      recentSessions,
      priorityWeights: priorityWeightsRef.current,
      blockingMeta,
    };
  }, [currentEnergy, taskSig, projectSig, sessionSig]);

  const enrichedTasks = useMemo(
    () => enrichTasksWithBlocking(tasks, context.projects),
    [taskSig, projectSig]
  );

  const nextTask = useMemo(() => {
    if (loading || !enrichedTasks.length) return null;
    const incomplete = enrichedTasks.filter(
      (t) => !t.deleted && t.status !== TASK_STATUS.COMPLETED && !t.completed
    );
    return getNextBestTask(incomplete, context);
  }, [enrichedTasks, context, loading]);

  const nextTaskId = nextTask?.task?.id ?? null;

  const allPriorities = useMemo(() => {
    if (loading || !enrichedTasks.length) return [];

    const incomplete = enrichedTasks.filter(
      (t) => !t.deleted && t.status !== TASK_STATUS.COMPLETED && !t.completed
    );

    return incomplete
      .map((task) => {
        const { priorityScore, explanation, blocked } = calculatePriority(task, context);
        return {
          taskId: task.id,
          taskTitle: task.title,
          priorityScore,
          explanation,
          blocked,
        };
      })
      .sort((a, b) => {
        if (a.blocked !== b.blocked) return a.blocked ? 1 : -1;
        const diff = (b.priorityScore || 0) - (a.priorityScore || 0);
        if (diff !== 0) return diff;
        return String(a.taskId).localeCompare(String(b.taskId));
      });
  }, [enrichedTasks, context, loading]);

  return {
    nextTask,
    nextTaskId,
    allPriorities,
    loading,
    tasks: enrichedTasks,
    projects,
    recentSessions,
    sessionHistory,
    context,
  };
};

export const useTaskInferences = (task, context) => {
  const [inferredTask, setInferredTask] = useState(task);
  const taskId = task?.id;

  useEffect(() => {
    if (taskId && context) {
      setInferredTask(
        updateTaskInferences(task, context, context.recentSessions || [])
      );
    }
  }, [taskId, context]);

  return inferredTask;
};
