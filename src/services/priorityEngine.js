/**
 * Execution-aware priority engine — deterministic, defensive scoring.
 */

import { computeProjectBlocking } from './executionOrdering';
import { TASK_STATUS } from './normalization';
import {
  projectDeadlineFocusBoost,
  projectPriorityToNumeric,
} from './projectModel';

const DEBUG_PRIORITY = import.meta.env?.DEV && import.meta.env?.VITE_DEBUG_PRIORITY === 'true';

export const safeScore = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** @type {Record<string, number>} */
const LEGACY_PRIORITY_MAP = {
  critical: 5,
  urgent: 5,
  high: 4,
  medium: 3,
  normal: 3,
  low: 2,
  background: 1,
  minimal: 1,
};

/**
 * Normalize user-set priority (1–5) from numbers or legacy string values.
 *
 * @param {unknown} value
 * @param {number} [fallback=3]
 * @returns {number}
 */
export const normalizeUserPriority = (value, fallback = 3) => {
  if (value == null || value === '') return fallback;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (LEGACY_PRIORITY_MAP[lower] != null) return LEGACY_PRIORITY_MAP[lower];
  }
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return clamp(Math.round(n), 1, 5);
};

/**
 * Label for user-set priority (1–5).
 *
 * @param {unknown} priority
 * @returns {string}
 */
export const getUserPriorityLabel = (priority) => {
  const p = normalizeUserPriority(priority, 3);
  if (p >= 5) return 'Critical';
  if (p >= 4) return 'High';
  if (p >= 3) return 'Medium';
  if (p >= 2) return 'Low';
  return 'Background';
};

/**
 * Label for computed scheduler/priority-engine score (0–100).
 *
 * @param {number} scoreOrPriority
 * @returns {string}
 */
export const getPriorityLabel = (scoreOrPriority) => {
  const score = safeScore(scoreOrPriority, 0);
  if (score >= 85) return 'Critical';
  if (score >= 68) return 'High';
  if (score >= 45) return 'Medium';
  if (score >= 25) return 'Low';
  return 'Background';
};

/**
 * Collapse the engine score (0–100) to three user-facing bands.
 * Uses the same thresholds as {@link getPriorityLabel}.
 *
 * @param {number} scoreOrPriority
 * @returns {'Low' | 'Medium' | 'High'}
 */
export const getPriorityBand = (scoreOrPriority) => {
  const fine = getPriorityLabel(scoreOrPriority);
  if (fine === 'High' || fine === 'Critical') return 'High';
  if (fine === 'Medium') return 'Medium';
  return 'Low';
};

const safeDate = (value) => {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const logPriorityDebug = (message, payload) => {
  if (DEBUG_PRIORITY) {
    console.debug(`[priority] ${message}`, payload);
  }
};

const isComplete = (task) =>
  task?.completed === true || task?.status === TASK_STATUS.COMPLETED;

/**
 * @param {Object} task
 * @param {Object} context
 * @returns {{ priorityScore: number, explanation: string, factors: object[], blocked: boolean, scoreBreakdown: object }}
 */
export const calculatePriority = (task, context) => {
  const {
    currentEnergy = 'medium',
    currentTime = new Date(),
    projects = new Map(),
    recentSessions = [],
    priorityWeights = {},
    blockingMeta = null,
  } = context;

  const weights = {
    deadlineProximity: safeScore(priorityWeights.deadlineProximity, 1),
    personalImportance: safeScore(priorityWeights.personalImportance, 1),
    projectImportance: safeScore(priorityWeights.projectImportance, 1),
    postponementFrequency: safeScore(priorityWeights.postponementFrequency, 1),
    effortVsTime: safeScore(priorityWeights.effortVsTime, 1),
    energyCompatibility: safeScore(priorityWeights.energyCompatibility, 1),
    executability: safeScore(priorityWeights.executability, 1.2),
    strategicUnlock: safeScore(priorityWeights.strategicUnlock, 0.8),
  };

  const blockInfo = blockingMeta?.get?.(task.id);
  const isBlocked = Boolean(blockInfo?.isBlocked);

  const factors = [];
  let rawSum = 0;

  const deadlineScore = calculateDeadlineScore(task, currentTime);
  rawSum += deadlineScore * weights.deadlineProximity;
  factors.push({ name: 'deadline', score: deadlineScore });

  const importanceScore = calculateImportanceScore(task);
  rawSum += importanceScore * weights.personalImportance;
  factors.push({ name: 'importance', score: importanceScore });

  const projectScore = calculateProjectScore(task, projects, currentTime);
  rawSum += projectScore * weights.projectImportance;
  factors.push({ name: 'project', score: projectScore });

  const postponementScore = calculatePostponementScore(task);
  rawSum += postponementScore * weights.postponementFrequency;
  factors.push({ name: 'postponement', score: postponementScore });

  const effortTimeScore = calculateEffortTimeScore(task, currentTime);
  rawSum += effortTimeScore * weights.effortVsTime;
  factors.push({ name: 'effort-time', score: effortTimeScore });

  const energyScore = calculateEnergyCompatibility(task, currentEnergy, recentSessions);
  rawSum += energyScore * weights.energyCompatibility;
  factors.push({ name: 'energy', score: energyScore });

  const executabilityScore = isBlocked ? 5 : 95;
  rawSum += executabilityScore * weights.executability;
  factors.push({ name: 'executability', score: executabilityScore });

  const unlocks = safeScore(blockInfo?.unlocksCount, 0);
  const unlockScore = clamp(unlocks * 18, 0, 90);
  rawSum += unlockScore * weights.strategicUnlock;
  factors.push({ name: 'strategic-unlock', score: unlockScore });

  const maxPossibleScore = Object.values(weights).reduce((sum, w) => sum + safeScore(w, 0), 0) * 100;
  let normalizedScore = maxPossibleScore > 0
    ? clamp((rawSum / maxPossibleScore) * 100, 0, 100)
    : 0;

  if (isBlocked) {
    normalizedScore = clamp(normalizedScore * 0.15, 0, 25);
  }

  normalizedScore = safeScore(Math.round(normalizedScore * 100) / 100, 0);

  if (!Number.isFinite(normalizedScore)) {
    logPriorityDebug('invalid score reset', { taskId: task.id, rawSum, maxPossibleScore });
    normalizedScore = 0;
  }

  const topFactor = factors.reduce(
    (max, f) => (safeScore(f.score) > safeScore(max.score) ? f : max),
    factors[0] || { name: 'balanced', score: 0 }
  );

  const explanation = generateExplanation(topFactor, task, context, blockInfo);

  const result = {
    priorityScore: normalizedScore,
    explanation,
    factors,
    blocked: isBlocked,
    scoreBreakdown: {
      rawSum: safeScore(rawSum),
      maxPossibleScore: safeScore(maxPossibleScore),
      isBlocked,
      unlocks,
    },
  };

  if (DEBUG_PRIORITY) {
    logPriorityDebug('score', { taskId: task.id, title: task.title, ...result });
  }

  return result;
};

const calculateDeadlineScore = (task, currentTime) => {
  const now = safeDate(currentTime) || new Date();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);

  const evaluate = (deadlineValue, overdueScore, todayScore, tomorrowScore, weekScore, decayFactor) => {
    const deadline = safeDate(deadlineValue);
    if (!deadline) return null;
    const d = new Date(deadline);
    d.setHours(0, 0, 0, 0);
    const daysUntil = Math.ceil((d - dayStart) / (1000 * 60 * 60 * 24));
    if (!Number.isFinite(daysUntil)) return null;
    if (daysUntil < 0) return overdueScore;
    if (daysUntil === 0) return todayScore;
    if (daysUntil === 1) return tomorrowScore;
    if (daysUntil <= 3) return weekScore;
    if (daysUntil <= 7) return Math.max(20, weekScore - 15);
    return Math.max(10, 100 - daysUntil * decayFactor);
  };

  const hard =
    evaluate(task.deadline || task.hardDeadline, 100, 95, 85, 70, 2) ??
    evaluate(task.softDeadline, 80, 70, 60, 50, 1.5);

  return safeScore(hard, 10);
};

const calculateImportanceScore = (task) => {
  const p = normalizeUserPriority(task.priority ?? task.personalImportance, 3);
  return clamp((p / 5) * 100, 0, 100);
};

const calculateProjectScore = (task, projects, currentTime = new Date()) => {
  if (!task.projectId) return 50;
  const project = projects instanceof Map ? projects.get(task.projectId) : null;
  if (!project) return 50;
  if (project.archived) return 20;

  let score = 50;

  if (project.stalledStatus) score -= 20;

  const velocity = safeScore(project.completionVelocity, 5);
  score = clamp(Math.max(30, Math.min(100, velocity * 10)), 30, 100);

  const priorityNumeric = projectPriorityToNumeric(project.priority);
  score = clamp(score + (priorityNumeric - 3) * 8, 20, 100);

  if (project.schedulingPreference === 'deadline-focused' && project.deadline) {
    const boost = projectDeadlineFocusBoost(project.deadline, currentTime);
    score = clamp(score + boost * 35, 20, 100);
  }

  return score;
};

const calculatePostponementScore = (task) => {
  const postponements = safeScore(task.postponedCount, 0);
  return clamp(100 - postponements * 16, 20, 100);
};

const calculateEffortTimeScore = (task, currentTime) => {
  const effortMap = { low: 1, medium: 2, high: 3 };
  const taskEffort = effortMap[task.difficulty || task.estimatedEffort] || 2;
  const deadline = task.deadline || task.hardDeadline || task.softDeadline;
  const deadlineDate = safeDate(deadline);
  if (!deadlineDate) return 50;

  const now = safeDate(currentTime) || new Date();
  const hoursRemaining = (deadlineDate - now) / (1000 * 60 * 60);
  if (!Number.isFinite(hoursRemaining)) return 50;

  const estimatedHoursNeeded = taskEffort * 1.5;
  if (hoursRemaining < estimatedHoursNeeded) {
    const ratio = (estimatedHoursNeeded - hoursRemaining) / estimatedHoursNeeded;
    return clamp(50 + 50 * safeScore(ratio, 0), 50, 100);
  }
  if (hoursRemaining < estimatedHoursNeeded * 2) return 60;
  return 40;
};

const calculateEnergyCompatibility = (task, currentEnergy, recentSessions) => {
  const energyMap = { low: 1, medium: 2, high: 3 };
  const currentEnergyLevel = energyMap[currentEnergy] || 2;
  const taskDifficulty = energyMap[task.difficulty || task.perceivedDifficulty] || 2;
  const energyDiff = Math.abs(currentEnergyLevel - taskDifficulty);
  let baseScore = clamp(100 - energyDiff * 30, 0, 100);

  if (recentSessions.length > 0) {
    const completed = recentSessions.filter((s) => s.completed).length;
    const recentSuccess = completed / recentSessions.length;
    const adjustment = (recentSuccess - 0.5) * 20;
    baseScore = clamp(baseScore + adjustment, 0, 100);
  }

  return safeScore(baseScore, 50);
};

const generateExplanation = (topFactor, task, context, blockInfo) => {
  if (blockInfo?.isBlocked && blockInfo.blockedByTitle) {
    return `Blocked until: ${blockInfo.blockedByTitle}`;
  }

  const factorName = topFactor?.name || 'balanced';

  switch (factorName) {
    case 'deadline': {
      const deadline = safeDate(task.deadline || task.hardDeadline);
      if (!deadline) return 'No deadline set';
      const now = safeDate(context.currentTime) || new Date();
      const daysUntil = Math.ceil((deadline - now) / (1000 * 60 * 60 * 24));
      if (daysUntil < 0) return 'Overdue';
      if (daysUntil === 0) return 'Due today';
      return `Due in ${daysUntil} day${daysUntil > 1 ? 's' : ''}`;
    }
    case 'importance':
      return `${getUserPriorityLabel(task.priority ?? task.personalImportance)} priority`;
    case 'project':
      return task.projectId ? 'Active project momentum' : 'Standalone task';
    case 'postponement':
      return task.postponedCount > 0
        ? `Postponed ${task.postponedCount}×`
        : 'Quick momentum win';
    case 'effort-time':
      if (safeScore(task.estimatedDuration ?? task.estimated_duration, 60) <= 30) {
        return 'Quick momentum win';
      }
      return 'Fits available effort';
    case 'energy':
      return context.currentEnergy === 'low'
        ? 'Good low-energy task'
        : `Fits ${context.currentEnergy || 'medium'} focus`;
    case 'strategic-unlock':
      return blockInfo?.unlocksCount > 0
        ? `Blocks ${blockInfo.unlocksCount} later task${blockInfo.unlocksCount > 1 ? 's' : ''}`
        : 'Keeps project moving';
    case 'executability':
      return 'Ready to execute now';
    default:
      return 'Balanced execution priority';
  }
};

/**
 * @param {Array} tasks - incomplete tasks only recommended
 */
export const getNextBestTask = (tasks, context) => {
  if (!tasks?.length) return null;

  const incomplete = tasks.filter((t) => !isComplete(t));
  if (!incomplete.length) return null;

  const blockingMeta = context.blockingMeta || computeProjectBlocking(incomplete, context.projects);
  const enrichedContext = { ...context, blockingMeta };

  const tasksWithPriority = incomplete.map((task) => {
    const result = calculatePriority(task, enrichedContext);
    return {
      task,
      priorityScore: result.priorityScore,
      explanation: result.explanation,
      blocked: result.blocked,
      factors: result.factors,
      scoreBreakdown: result.scoreBreakdown,
    };
  });

  const executable = tasksWithPriority.filter((t) => !t.blocked);
  const pool = executable.length > 0 ? executable : tasksWithPriority;

  pool.sort((a, b) => {
    const scoreDiff = safeScore(b.priorityScore) - safeScore(a.priorityScore);
    if (scoreDiff !== 0) return scoreDiff;
    const orderA = safeScore(a.task.sortOrder ?? a.task.projectOrder, Number.MAX_SAFE_INTEGER);
    const orderB = safeScore(b.task.sortOrder ?? b.task.projectOrder, Number.MAX_SAFE_INTEGER);
    if (orderA !== orderB) return orderA - orderB;
    return String(a.task.id).localeCompare(String(b.task.id));
  });

  const top = pool[0];
  if (!top || isComplete(top.task)) return null;

  return {
    task: top.task,
    priorityScore: top.priorityScore,
    explanation: top.explanation,
    blocked: top.blocked,
    allPriorities: tasksWithPriority.map((t) => ({
      taskId: t.task.id,
      priorityScore: t.priorityScore,
      explanation: t.explanation,
      blocked: t.blocked,
    })),
  };
};

export const updateTaskInferences = (task, context, recentSessions = []) => {
  const blockingMeta = context.blockingMeta || computeProjectBlocking([task], context.projects);
  const { priorityScore, explanation, factors } = calculatePriority(task, {
    ...context,
    blockingMeta,
  });

  const taskSessions = (recentSessions || []).filter((s) => s.taskId === task.id);
  const averagePomodoros = taskSessions.length > 0
    ? taskSessions.reduce((sum, s) => sum + safeScore(s.duration, 25) / 25, 0) / taskSessions.length
    : estimatePomodorosFromEffort(task.estimatedEffort);

  const completionRate = taskSessions.length > 0
    ? taskSessions.filter((s) => s.completed).length / taskSessions.length
    : 0.5;

  const urgencyScore = calculateDeadlineScore(task, context.currentTime);
  const procrastinationScore = 100 - calculatePostponementScore(task);
  const difficultyMap = { low: 1, medium: 2, high: 3 };
  const taskDifficulty = task.difficulty || task.perceivedDifficulty || 'medium';
  const cognitiveLoadScore = ((difficultyMap[taskDifficulty] || 2) / 3) * 100;
  const energyFitScore = calculateEnergyCompatibility(
    task,
    context.currentEnergy,
    recentSessions
  );

  return {
    ...task,
    urgencyScore: Math.round(safeScore(urgencyScore)),
    procrastinationScore: Math.round(safeScore(procrastinationScore)),
    cognitiveLoadScore: Math.round(safeScore(cognitiveLoadScore)),
    energyFitScore: Math.round(safeScore(energyFitScore)),
    priorityScore: safeScore(Math.round(priorityScore * 100) / 100),
    averagePomodorosRequired: safeScore(Math.round(averagePomodoros * 10) / 10, 2),
    completionSuccessRate: safeScore(Math.round(completionRate * 100) / 100, 0.5),
    priorityExplanation: explanation,
    updatedAt: new Date().toISOString(),
  };
};

const estimatePomodorosFromEffort = (effort) => {
  const effortMap = { low: 1, medium: 2, high: 4 };
  return effortMap[effort] || 2;
};
