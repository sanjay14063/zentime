/**
 * Productivity heuristics for Scheduler v1 placement.
 *
 * Capacity limits encode sustainable focus budgets — not arbitrary task counts.
 * Post-schedule refinement is scored by Expected Execution in `optimization/`.
 */
import { DEFAULT_SCHEDULING_CONFIG } from '../config/schedulingConfig.js';
import { ceilToQuarterHour, snapDuration } from './utils.js';
import {
  adaptiveRecoveryBuffer,
  isMonday,
  isWeekend,
} from './dailyCapacity.js';

export {
  getDayOfWeek,
  isWeekend,
  isMonday,
  getDailyCapacityMinutes,
  computeDailyCapacityModel,
  adaptiveRecoveryBuffer,
} from './dailyCapacity.js';

/**
 * Defaults mirrored from `config/schedulingConfig.js`.
 *
 * These exist so callers without a resolved config still behave consistently.
 * Anything on the scheduling path should read `context.schedulingConfig` instead,
 * which honours user overrides.
 */
export const PLANNED_UTILIZATION_TARGET = DEFAULT_SCHEDULING_CONFIG.utilization.plannedTarget;
export const PLANNED_UTILIZATION_MAX = DEFAULT_SCHEDULING_CONFIG.utilization.plannedMax;
export const MAX_DEEP_WORK_MINUTES = DEFAULT_SCHEDULING_CONFIG.session.kinds.deep.maxMinutes;
export const RECOVERY_BUFFER_MINUTES = DEFAULT_SCHEDULING_CONFIG.recovery.micro.minMinutes;
export const DEEP_WORK_BREAK_MINUTES = DEFAULT_SCHEDULING_CONFIG.recovery.micro.maxMinutes;
export const DAY_START_OFFSETS = DEFAULT_SCHEDULING_CONFIG.dayStartOffsets;

/**
 * Infer cognitive demand from title when metadata is missing.
 * @param {string} title
 * @returns {'low'|'medium'|'high'}
 */
export function inferEnergyFromTitle(title) {
  const t = String(title || '').toLowerCase();
  if (/research|essay|project|exam|build|implement|presentation|analyze|thesis|design|architect/.test(t)) {
    return 'high';
  }
  if (/email|call|reply|organize|file|sort|inbox|quick|admin|errand/.test(t)) {
    return 'low';
  }
  if (/write|study|prepare|review|read|homework|assignment/.test(t)) {
    return 'medium';
  }
  return 'medium';
}

/**
 * Cognitive demand for a task — an explicit value always wins over inference.
 *
 * @param {import('../models/ExecutionTask.ts').ExecutionTask} task
 * @returns {'low'|'medium'|'high'}
 */
export function resolveTaskEnergy(task) {
  if (task.energy === 'low' || task.energy === 'medium' || task.energy === 'high') {
    return task.energy;
  }
  return inferEnergyFromTitle(task.title);
}

/**
 * Task duration in minutes from the normalized task (includes estimates).
 *
 * @param {import('../models/ExecutionTask.ts').ExecutionTask} task
 * @returns {number}
 */
export function resolveTaskDuration(task) {
  const minutes = Number(task.estimatedMinutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 0;
}

/**
 * Max continuous segment size — lower confidence allows easier splitting.
 *
 * @param {import('../models/ExecutionTask.ts').ExecutionTask} task
 * @param {number} defaultMax
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} [config]
 * @returns {number}
 */
export function resolveMaxChunkMinutes(task, defaultMax, config = DEFAULT_SCHEDULING_CONFIG) {
  const confidence = task.durationConfidence ?? 'HIGH';
  const focusedMax = config.session.kinds.focused?.maxMinutes ?? 75;
  const adminMax = config.session.kinds.admin?.maxMinutes ?? 60;

  if (confidence === 'LOW') {
    return Math.min(defaultMax, adminMax, Math.max(30, Math.floor(resolveTaskDuration(task) / 2)));
  }
  if (confidence === 'MEDIUM') {
    return Math.min(defaultMax, focusedMax);
  }
  return defaultMax;
}

/**
 * @typedef {Object} WorkSegment
 * @property {import('../models/ExecutionTask.ts').ExecutionTask} task
 * @property {number} duration
 * @property {number} segmentIndex
 * @property {number} segmentTotal
 * @property {'low'|'medium'|'high'} energy
 * @property {number} [priorityScore]
 */

/**
 * Split long tasks into schedulable segments (same task, multiple blocks allowed).
 *
 * @param {import('../models/ExecutionTask.ts').ExecutionTask} task
 * @param {number} [maxChunkMinutes] Longest continuous bout, from session config
 * @param {{ minMinutes?: number, granularityMinutes?: number }} [grid]
 * @returns {WorkSegment[]}
 */
export function splitIntoWorkSegments(task, maxChunkMinutes = MAX_DEEP_WORK_MINUTES, grid = {}) {
  const total = resolveTaskDuration(task);
  const energy = resolveTaskEnergy(task);
  const { minMinutes = 15, granularityMinutes = 15 } = grid;
  const snap = (minutes) => snapDuration(minutes, minMinutes, granularityMinutes);

  if (total <= 0) return [];

  if (total <= maxChunkMinutes) {
    return [{
      task,
      duration: snap(total),
      segmentIndex: 0,
      segmentTotal: 1,
      energy,
    }];
  }

  /** @type {WorkSegment[]} */
  const segments = [];
  let remaining = total;
  let index = 0;

  while (remaining > 0) {
    const chunk = Math.min(maxChunkMinutes, remaining);
    segments.push({
      task,
      duration: snap(chunk),
      segmentIndex: index,
      segmentTotal: 0,
      energy,
    });
    remaining -= chunk;
    index += 1;
  }

  for (const seg of segments) {
    seg.segmentTotal = segments.length;
  }

  return segments;
}

/**
 * Deterministic start offset for variety across days.
 * @param {string} dateKey
 * @param {string} planFromDate
 */
export function dayStartOffset(dateKey, planFromDate) {
  if (dateKey === planFromDate) return 0;

  const [y, m, d] = planFromDate.split('-').map(Number);
  const [y2, m2, d2] = dateKey.split('-').map(Number);
  const start = Date.UTC(y, m - 1, d);
  const current = Date.UTC(y2, m2 - 1, d2);
  const dayIndex = Math.round((current - start) / 86_400_000);
  return DAY_START_OFFSETS[((dayIndex % DAY_START_OFFSETS.length) + DAY_START_OFFSETS.length) % DAY_START_OFFSETS.length];
}

/**
 * Score how desirable a day is for placing a work segment (higher = better).
 */
export function scoreDayPlacement({
  dateKey,
  currentDate,
  planningStartDate,
  plannedMinutes,
  capacityMinutes,
  hardCeilingMinutes,
  projectsOnDay,
  segmentProjectId,
  lastEnergy,
  segmentEnergy,
  dayIndex,
}) {
  let score = 100;

  const horizonStart = planningStartDate ?? currentDate;
  if (dateKey < horizonStart) return -Infinity;

  const ceiling = hardCeilingMinutes ?? capacityMinutes;
  const remaining = capacityMinutes - plannedMinutes;
  if (remaining <= 0 && plannedMinutes >= ceiling) return -Infinity;

  score += Math.min(50, remaining / 2);

  const utilization = capacityMinutes > 0 ? plannedMinutes / capacityMinutes : 1;
  if (plannedMinutes >= ceiling) return -Infinity;
  if (utilization > PLANNED_UTILIZATION_MAX) return -Infinity;
  score -= utilization * 15;

  if (isMonday(dateKey)) score -= 8;
  if (isWeekend(dateKey)) score -= 15;

  if (dateKey === currentDate || dateKey === horizonStart) {
    score += 55;
    if (remaining > 60) score += 25;
  } else if (dayIndex <= 2 && remaining > 90) {
    score += 20;
  }

  if (projectsOnDay.size === 1 && segmentProjectId && projectsOnDay.has(segmentProjectId)) {
    score -= 12;
  } else if (segmentProjectId && !projectsOnDay.has(segmentProjectId)) {
    score += 10;
  }

  if (lastEnergy) {
    const energyRank = { low: 1, medium: 2, high: 3 };
    const diff = Math.abs(energyRank[segmentEnergy] - energyRank[lastEnergy]);
    score += diff * 6;
  }

  return score;
}

/**
 * @param {'low'|'medium'|'high'} lastEnergy
 * @param {'low'|'medium'|'high'} nextEnergy
 * @param {number} [taskDurationMinutes]
 * @param {number} [accumulatedFocusMinutes]
 * @returns {number}
 */
export function recoveryBufferAfter(lastEnergy, nextEnergy, taskDurationMinutes = 60, accumulatedFocusMinutes = 0) {
  return adaptiveRecoveryBuffer({
    taskDurationMinutes,
    accumulatedFocusMinutes,
    lastEnergy,
    nextEnergy,
  });
}

/**
 * @param {number} windowStart
 * @param {string} dateKey
 * @param {string} planFromDate
 */
export function applyDayStartOffset(windowStart, dateKey, planFromDate) {
  return ceilToQuarterHour(windowStart + dayStartOffset(dateKey, planFromDate));
}

/**
 * Score a free window for placement — prefer spreading across the day.
 *
 * @param {Object} params
 * @param {number} params.windowIndex
 * @param {number} params.windowSize
 * @param {number} params.windowPlannedMinutes
 * @param {number} params.duration
 * @param {number} params.totalWindows
 * @param {number} params.tasksInDay
 */
export function scoreWindowPlacement({
  windowIndex,
  windowSize,
  windowPlannedMinutes,
  duration,
  totalWindows,
  tasksInDay,
}) {
  let score = 100;

  score -= windowPlannedMinutes * 0.4;

  if (tasksInDay > 0 && windowPlannedMinutes === 0) {
    score += 30;
  }

  if (totalWindows > 1 && windowIndex > 0 && tasksInDay >= windowIndex) {
    score += 20;
  }

  const slack = windowSize - duration;
  if (slack >= 15 && slack <= 90) score += 10;
  else if (slack > 120) score -= 5;

  return score;
}
