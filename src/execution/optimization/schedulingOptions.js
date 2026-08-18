/**
 * Shared scheduling options extracted from ExecutionContext for optimizer passes.
 *
 * @module optimization/schedulingOptions
 */

import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import { resolveTransitionMinutes } from '../config/resolveAdaptiveRecovery.js';

/**
 * @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext
 * @typedef {import('./buildTaskContext.js').TaskContextEntry} TaskContextEntry
 * @typedef {import('../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock
 */

/**
 * @param {ExecutionContext|undefined} executionContext
 * @returns {{ peakHourRanges: string[], energyProfiles: import('../scheduling/slotQuality.js').EnergyProfile[], workingHoursEnd: number, minGapMinutes: number }}
 */
export function schedulingOptionsFromContext(executionContext) {
  const config = resolveSchedulingConfig(executionContext?.schedulingConfig);
  return {
    peakHourRanges: executionContext?.constraints?.peakHourRanges ?? [],
    energyProfiles: executionContext?.preferences?.energyProfiles ?? [],
    executionWindowProfiles: executionContext?.preferences?.executionWindowProfiles ?? [],
    workingHoursEnd: executionContext?.constraints?.workingHours?.endMinutes ?? 1200,
    // Moving a task must leave room for the micro break the session policy
    // requires, otherwise two sessions end up running straight into each other.
    minGapMinutes: resolveTransitionMinutes(config),
  };
}

/**
 * @param {ExecutionBlock} task
 * @param {Map<string, TaskContextEntry>} taskContext
 * @param {ExecutionContext|undefined} executionContext
 * @param {Record<string, unknown>} [extra]
 */
export function moveOptionsForTask(task, taskContext, executionContext, extra = {}) {
  const meta = taskContext.get(task.taskId ?? '');
  return {
    ...schedulingOptionsFromContext(executionContext),
    taskEnergy: meta?.energy ?? 'medium',
    preferEnergyAware: true,
    ...extra,
  };
}

/**
 * @param {ExecutionContext|undefined} executionContext
 * @returns {string[]}
 */
export function peakHourRangesFromContext(executionContext) {
  return executionContext?.constraints?.peakHourRanges ?? [];
}

/**
 * Minimum recovery the session policy requires between consecutive work blocks.
 *
 * @param {ExecutionContext|undefined} executionContext
 * @returns {number}
 */
export function recoveryGapMinutes(executionContext) {
  const config = resolveSchedulingConfig(executionContext?.schedulingConfig);
  return resolveTransitionMinutes(config);
}
