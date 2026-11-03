/**
 * Deterministic component scorers for task priority.
 */

import {
  projectDeadlineFocusBoost,
  projectPriorityToNumeric,
} from '../../services/projectModel.js';

/** @typedef {import('../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */
/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * @param {string} fromKey
 * @param {string} toKey
 * @returns {number}
 */
export function daysBetweenDateKeys(fromKey, toKey) {
  const from = new Date(`${fromKey}T12:00:00Z`);
  const to = new Date(`${toKey}T12:00:00Z`);
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

/**
 * @param {ExecutionTask} task
 * @param {ExecutionContext} context
 * @returns {number} 0–25
 */
export function scoreDeadlineUrgency(task, context) {
  if (!task.dueDate) return 3;

  const daysUntil = daysBetweenDateKeys(context.currentDate, task.dueDate);

  if (daysUntil < 0) return 25;
  if (daysUntil === 0) return 22;
  if (daysUntil === 1) return 18;
  if (daysUntil <= 3) return 14;
  if (daysUntil <= 7) return 10;
  if (daysUntil <= 14) return 6;
  return 3;
}

/**
 * @param {ExecutionTask} task
 * @returns {number} 0–15
 */
export function scorePriority(task) {
  const p = clamp(Number(task.priority) || 3, 1, 5);
  return Math.round((p / 5) * 15);
}

/**
 * @param {ExecutionTask} task
 * @param {ExecutionContext} context
 * @returns {number} 0–15
 */
export function scoreDependencyChain(task, context) {
  if (task.isBlocked) return 0;

  let dependents = 0;
  for (const other of context.tasks) {
    if (other.id === task.id) continue;
    if (other.status === 'completed') continue;
    const deps = other.dependsOn ?? [];
    if (deps.includes(task.id)) dependents += 1;
  }

  let sequentialUnlocks = 0;
  if (task.projectId) {
    const project = context.projects.find((p) => p.id === task.projectId);
    if (project?.executionMode === 'sequential') {
      const projectTasks = context.tasks
        .filter((t) => t.projectId === task.projectId && t.status !== 'completed')
        .sort((a, b) => String(a.id).localeCompare(String(b.id)));
      const index = projectTasks.findIndex((t) => t.id === task.id);
      if (index === 0) sequentialUnlocks = Math.max(0, projectTasks.length - 1);
    }
  }

  const chainWeight = clamp(dependents * 4 + sequentialUnlocks * 3, 0, 15);
  return chainWeight;
}

/**
 * @param {ExecutionTask} task
 * @param {ExecutionContext} context
 * @returns {number} 0–10
 */
export function scoreProjectImportance(task, context) {
  if (!task.projectId) return 4;

  const project = context.projects.find((p) => p.id === task.projectId);
  if (!project) return 4;
  if (project.archived) return 1;

  let points = 6;

  if (project.executionMode === 'sequential') points += 2;

  const priorityNumeric = projectPriorityToNumeric(project.priority);
  points += priorityNumeric - 3;

  const openTasks = context.tasks.filter(
    (t) => t.projectId === project.id && t.status !== 'completed'
  ).length;
  if (openTasks >= 3) points += 1;
  if (openTasks === 1) points += 1;

  if (project.schedulingPreference === 'deadline-focused' && project.deadline) {
    const now = context.currentTime ? new Date(context.currentTime) : new Date(`${context.currentDate}T12:00:00`);
    const boost = projectDeadlineFocusBoost(project.deadline, now);
    points += Math.round(boost * 3);
  }

  return clamp(points, 0, 10);
}

/**
 * @param {ExecutionTask} task
 * @returns {number} 0–8
 */
export function scoreEstimatedDuration(task) {
  const minutes = Number(task.estimatedMinutes) || 30;

  if (minutes <= 20) return 7;
  if (minutes <= 45) return 8;
  if (minutes <= 90) return 6;
  if (minutes <= 180) return 4;
  return 2;
}

/**
 * @param {ExecutionTask} task
 * @param {ExecutionContext} context
 * @returns {number} 0–8
 */
export function scoreTaskAge(task, context) {
  if (!task.createdAt) return 2;

  const createdKey = task.createdAt.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(createdKey)) return 2;

  const ageDays = daysBetweenDateKeys(createdKey, context.currentDate);
  if (ageDays <= 0) return 1;
  if (ageDays <= 2) return 2;
  if (ageDays <= 7) return 4;
  if (ageDays <= 14) return 6;
  return 8;
}

/**
 * @param {ExecutionTask} task
 * @param {ExecutionContext} context
 * @returns {number} 0–15
 */
export function scoreOverduePenalty(task, context) {
  if (!task.dueDate) return 0;

  const daysOverdue = daysBetweenDateKeys(task.dueDate, context.currentDate);
  if (daysOverdue <= 0) return 0;

  return clamp(5 + daysOverdue * 3, 0, 15);
}

/**
 * @param {ExecutionContext} context
 * @returns {{ workingMinutes: number, committedMinutes: number, availableMinutes: number }}
 */
export function getTodayCapacity(context) {
  const { workingHours } = context.constraints;
  const workingMinutes = Math.max(0, workingHours.endMinutes - workingHours.startMinutes);

  const todayCommitments = context.commitments.filter((c) => c.dateKey === context.currentDate);
  const committedMinutes = todayCommitments.reduce(
    (sum, c) => sum + Math.max(0, c.endMinutes - c.startMinutes),
    0
  );

  let availableMinutes = workingMinutes - committedMinutes;

  if (context.currentTimeMinutes > workingHours.startMinutes) {
    const elapsed = Math.min(
      context.currentTimeMinutes,
      workingHours.endMinutes
    ) - workingHours.startMinutes;
    availableMinutes = Math.max(0, availableMinutes - Math.max(0, elapsed));
  }

  return { workingMinutes, committedMinutes, availableMinutes };
}

/**
 * @param {ExecutionContext} context
 * @returns {number} 0–7
 */
export function scoreCalendarPressure(context) {
  const { workingMinutes, committedMinutes } = getTodayCapacity(context);
  if (workingMinutes <= 0) return 0;

  const pressure = committedMinutes / workingMinutes;
  return clamp(Math.round(pressure * 7), 0, 7);
}

/**
 * @param {ExecutionTask} task
 * @param {ExecutionContext} context
 * @returns {number} 0–7
 */
export function scoreAvailableFocusTime(task, context) {
  if (task.isBlocked) return 0;

  const { availableMinutes } = getTodayCapacity(context);
  const duration = Number(task.estimatedMinutes) || 30;

  if (availableMinutes <= 0) return 1;
  if (duration <= availableMinutes) return 7;
  if (duration <= availableMinutes * 1.5) return 5;
  if (duration <= availableMinutes * 2) return 3;
  return 1;
}
