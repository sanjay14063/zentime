import { PRIORITY_COMPONENT_MAX } from '../models/TaskPriorityScore.ts';
import {
  scoreAvailableFocusTime,
  scoreCalendarPressure,
  scoreDeadlineUrgency,
  scoreDependencyChain,
  scoreEstimatedDuration,
  scoreOverduePenalty,
  scorePriority,
  scoreProjectImportance,
  scoreTaskAge,
} from './components.js';

/** @typedef {import('../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */
/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/TaskPriorityScore.ts').TaskPriorityScore} TaskPriorityScore */
/** @typedef {import('../models/TaskPriorityScore.ts').TaskPriorityComponent} TaskPriorityComponent */

const BLOCKED_SCORE_CAP = 25;
const BLOCKED_MULTIPLIER = 0.2;

/** @type {Array<{ key: keyof typeof PRIORITY_COMPONENT_MAX, label: string, score: Function }>} */
const COMPONENT_DEFS = [
  { key: 'deadlineUrgency', label: 'Deadline', score: scoreDeadlineUrgency },
  { key: 'priority', label: 'Priority', score: scorePriority },
  { key: 'dependencyChain', label: 'Dependencies', score: scoreDependencyChain },
  { key: 'projectImportance', label: 'Project', score: scoreProjectImportance },
  { key: 'estimatedDuration', label: 'Duration fit', score: scoreEstimatedDuration },
  { key: 'taskAge', label: 'Task age', score: scoreTaskAge },
  { key: 'overduePenalty', label: 'Overdue', score: scoreOverduePenalty },
  { key: 'calendarPressure', label: 'Calendar pressure', score: scoreCalendarPressure },
  { key: 'availableFocusTime', label: 'Available Focus', score: scoreAvailableFocusTime },
];

/**
 * Compute confidence (0–1) from input data completeness.
 * @param {ExecutionTask} task
 * @param {ExecutionContext} context
 * @returns {number}
 */
export function computeConfidence(task, context) {
  let confidence = 0.35;

  if (task.dueDate) confidence += 0.15;
  if (task.estimatedMinutes > 0) confidence += 0.15;
  if (task.projectId) confidence += 0.1;
  if (task.createdAt) confidence += 0.08;
  if (context.commitments.length > 0) confidence += 0.07;
  if (context.constraints.workingHours.endMinutes > context.constraints.workingHours.startMinutes) {
    confidence += 0.07;
  }

  return Math.round(Math.min(1, confidence) * 100) / 100;
}

/**
 * @param {TaskPriorityComponent[]} components
 * @param {number} total
 * @param {boolean} blocked
 * @returns {string}
 */
export function buildExplanation(components, total, blocked) {
  const top = [...components]
    .sort((a, b) => {
      const diff = b.points - a.points;
      if (diff !== 0) return diff;
      return a.key.localeCompare(b.key);
    })
    .filter((c) => c.points > 0)
    .slice(0, 4);

  const parts = top.map((c) => `${c.label} +${c.points}`);
  const summary = parts.length > 0 ? parts.join(' · ') : 'Balanced priority';
  const blockedNote = blocked ? ' (blocked — score reduced)' : '';

  return `${summary} · Final Score = ${total}${blockedNote}`;
}

/**
 * Score a single task deterministically within an ExecutionContext.
 *
 * Does not schedule or mutate the context.
 *
 * @param {ExecutionTask} task
 * @param {ExecutionContext} context
 * @returns {TaskPriorityScore}
 */
export function scoreTask(task, context) {
  /** @type {TaskPriorityComponent[]} */
  const components = COMPONENT_DEFS.map(({ key, label, score }) => {
    const maxPoints = PRIORITY_COMPONENT_MAX[key];
    const rawPoints = key === 'priority' || key === 'estimatedDuration'
      ? score(task)
      : key === 'calendarPressure'
        ? score(context)
        : score(task, context);

    const points = Math.min(maxPoints, Math.max(0, Math.round(rawPoints)));

    return { key, label, points, maxPoints };
  });

  const rawTotal = components.reduce((sum, c) => sum + c.points, 0);
  const blocked = Boolean(task.isBlocked);

  let total = Math.min(100, rawTotal);
  if (blocked) {
    total = Math.min(BLOCKED_SCORE_CAP, Math.round(total * BLOCKED_MULTIPLIER));
  }

  const confidence = computeConfidence(task, context);
  const explanation = buildExplanation(components, total, blocked);

  return {
    total,
    components,
    confidence,
    explanation,
    blocked,
  };
}

/**
 * Score all incomplete tasks and return sorted results (highest first).
 * Tie-break: lower task ID lexicographically for determinism.
 *
 * @param {ExecutionContext} context
 * @returns {Array<{ task: ExecutionTask, score: TaskPriorityScore }>}
 */
export function scoreTasks(context) {
  const scorable = context.tasks.filter((t) => t.status !== 'completed');

  return scorable
    .map((task) => ({ task, score: scoreTask(task, context) }))
    .sort((a, b) => {
      const diff = b.score.total - a.score.total;
      if (diff !== 0) return diff;
      return String(a.task.id).localeCompare(String(b.task.id));
    });
}
