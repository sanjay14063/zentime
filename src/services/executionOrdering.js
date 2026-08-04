/**
 * Project-scoped sequential execution and lightweight blocking.
 * Sequential logic never crosses project boundaries.
 */

import { TASK_STATUS } from './normalization';

export const EXECUTION_MODES = {
  INDEPENDENT: 'independent',
  SEQUENTIAL: 'sequential',
};

const isTaskComplete = (task) =>
  task?.completed === true || task?.status === TASK_STATUS.COMPLETED;

const sortKey = (task) => {
  const order = Number(task?.sortOrder ?? task?.projectOrder);
  if (Number.isFinite(order)) return order;
  const created = task?.createdAt ? new Date(task.createdAt).getTime() : 0;
  return Number.isFinite(created) ? created : 0;
};

/** Tasks in a project sorted by explicit order, then createdAt. */
export const getProjectTasksOrdered = (tasks, projectId) => {
  if (!projectId) return [];
  return tasks
    .filter((t) => t.projectId === projectId)
    .sort((a, b) => {
      const diff = sortKey(a) - sortKey(b);
      if (diff !== 0) return diff;
      return String(a.id).localeCompare(String(b.id));
    });
};

/**
 * @returns {Map<string, { isBlocked: boolean, blockedByTaskId: string|null, blockedByTitle: string|null, unlocksCount: number }>}
 */
export const computeProjectBlocking = (tasks, projects) => {
  const meta = new Map();
  const tasksByProject = new Map();

  tasks.forEach((task) => {
    if (!task.projectId) return;
    if (!tasksByProject.has(task.projectId)) {
      tasksByProject.set(task.projectId, []);
    }
    tasksByProject.get(task.projectId).push(task);
  });

  tasksByProject.forEach((projectTasks, projectId) => {
    const project = projects instanceof Map ? projects.get(projectId) : null;
    const mode = project?.executionMode || EXECUTION_MODES.INDEPENDENT;
    const ordered = [...projectTasks].sort((a, b) => {
      const diff = sortKey(a) - sortKey(b);
      if (diff !== 0) return diff;
      return String(a.id).localeCompare(String(b.id));
    });

    const incompleteIndices = ordered
      .map((t, i) => (!isTaskComplete(t) ? i : -1))
      .filter((i) => i >= 0);

    ordered.forEach((task, index) => {
      let isBlocked = false;
      let blockedByTaskId = null;
      let blockedByTitle = null;

      if (mode === EXECUTION_MODES.SEQUENTIAL && !isTaskComplete(task)) {
        const prevIncomplete = ordered
          .slice(0, index)
          .filter((t) => !isTaskComplete(t));
        if (prevIncomplete.length > 0) {
          const blocker = prevIncomplete[prevIncomplete.length - 1];
          isBlocked = true;
          blockedByTaskId = blocker.id;
          blockedByTitle = blocker.title || 'Previous task';
        }
      }

      const unlocksCount = incompleteIndices.filter((i) => i > index).length;

      meta.set(task.id, {
        isBlocked,
        blockedByTaskId,
        blockedByTitle,
        unlocksCount,
      });
    });
  });

  return meta;
};

export const enrichTasksWithBlocking = (tasks, projects) => {
  const blocking = computeProjectBlocking(tasks, projects);
  return tasks.map((task) => {
    const info = blocking.get(task.id);
    if (!info) return { ...task, isBlocked: false, blockedByTitle: null, unlocksCount: 0 };
    return {
      ...task,
      isBlocked: info.isBlocked,
      blockedByTaskId: info.blockedByTaskId,
      blockedByTitle: info.blockedByTitle,
      unlocksCount: info.unlocksCount,
    };
  });
};

/** Get only tasks that are ready to execute (not blocked, not completed) */
export const getExecutableTasks = (tasks, projects) => {
  const blockingMeta = computeProjectBlocking(tasks, projects);
  return tasks.filter(task => {
    if (isTaskComplete(task)) return false;
    const meta = blockingMeta.get(task.id);
    return !meta?.isBlocked;
  });
};

/** Get tasks that are blocked (and not completed) */
export const getBlockedTasks = (tasks, projects) => {
  const blockingMeta = computeProjectBlocking(tasks, projects);
  return tasks.filter(task => {
    if (isTaskComplete(task)) return false;
    const meta = blockingMeta.get(task.id);
    return meta?.isBlocked;
  });
};

/** Deterministic tie-break: sortOrder → priorityScore → title → id */
export const compareTasksForExecution = (a, b) => {
  const orderA = Number(a.sortOrder ?? a.projectOrder);
  const orderB = Number(b.sortOrder ?? b.projectOrder);
  if (Number.isFinite(orderA) && Number.isFinite(orderB) && orderA !== orderB) {
    return orderA - orderB;
  }

  const scoreDiff = (b.priorityScore || 0) - (a.priorityScore || 0);
  if (scoreDiff !== 0) return scoreDiff;

  const titleDiff = String(a.title || '').localeCompare(String(b.title || ''));
  if (titleDiff !== 0) return titleDiff;

  return String(a.id).localeCompare(String(b.id));
};
