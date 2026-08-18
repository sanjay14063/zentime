/** @typedef {import('../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */
/** @typedef {import('../models/DurationMeta.ts').DurationSourceType} DurationSourceType */
/** @typedef {import('../models/DurationMeta.ts').DurationConfidence} DurationConfidence */

import {
  formatDurationConfidenceLabel,
  formatDurationSourceLabel,
} from '../duration/estimateDuration.js';

/**
 * @param {ExecutionTask} task
 * @returns {DurationSourceType}
 */
export function resolveDurationSource(task) {
  return task.durationSource ?? (task.estimatedMinutes > 0 ? 'USER' : 'DEFAULT');
}

/**
 * @param {ExecutionTask} task
 * @returns {DurationConfidence}
 */
export function resolveDurationConfidence(task) {
  return task.durationConfidence ?? (resolveDurationSource(task) === 'USER' ? 'HIGH' : 'LOW');
}

/**
 * @param {DurationSourceType} source
 * @returns {string}
 */
export function formatDurationSource(source) {
  return formatDurationSourceLabel(source);
}

/**
 * @param {DurationConfidence} confidence
 * @returns {string}
 */
export function formatDurationConfidence(confidence) {
  return formatDurationConfidenceLabel(confidence);
}

/** @deprecated Use formatDurationSource with DurationSourceType */
export function formatDurationSourceLegacy(source) {
  if (source === 'user') return formatDurationSourceLabel('USER');
  if (source === 'missing') return formatDurationSourceLabel('DEFAULT');
  return formatDurationSourceLabel('DEFAULT');
}
