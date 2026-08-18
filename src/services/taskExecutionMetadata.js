/**
 * Task execution metadata — persistence, migration, and completion helpers.
 *
 * Collects estimate provenance and actual execution timing for future
 * personalized duration learning. Does not modify scheduling or estimates.
 *
 * @module services/taskExecutionMetadata
 */

import { resolveTaskDurationMeta } from '../execution/duration/estimateDuration.js';
import {
  buildEstimationAnalyticsRecord,
  computeEstimationError,
  formatEstimationError,
} from './estimationAnalytics.js';

/** @typedef {'USER'|'KEYWORD_LIBRARY'|'CATEGORY_DEFAULT'|'PROJECT_DEFAULT'|'FALLBACK'|'UNKNOWN'} EstimateSource */

export const ESTIMATE_SOURCES = Object.freeze({
  USER: 'USER',
  KEYWORD_LIBRARY: 'KEYWORD_LIBRARY',
  CATEGORY_DEFAULT: 'CATEGORY_DEFAULT',
  PROJECT_DEFAULT: 'PROJECT_DEFAULT',
  FALLBACK: 'FALLBACK',
  UNKNOWN: 'UNKNOWN',
});

export const ESTIMATE_CONFIDENCE = Object.freeze({
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  LOW: 'LOW',
});

const ENGINE_TO_ESTIMATE_SOURCE = {
  USER: ESTIMATE_SOURCES.USER,
  HEURISTIC: ESTIMATE_SOURCES.KEYWORD_LIBRARY,
  DEFAULT: ESTIMATE_SOURCES.FALLBACK,
  HISTORY: ESTIMATE_SOURCES.UNKNOWN,
};

const LEGACY_DURATION_TO_ESTIMATE = {
  USER: ESTIMATE_SOURCES.USER,
  HEURISTIC: ESTIMATE_SOURCES.KEYWORD_LIBRARY,
  DEFAULT: ESTIMATE_SOURCES.FALLBACK,
  HISTORY: ESTIMATE_SOURCES.UNKNOWN,
};

/**
 * @param {string|null|undefined} engineSource
 * @param {Object} [context]
 * @param {string} [context.ruleId]
 * @param {boolean} [context.projectContext]
 * @returns {EstimateSource}
 */
export function mapDurationSourceToEstimateSource(engineSource, context = {}) {
  if (engineSource === 'DEFAULT') {
    if (context.projectContext) return ESTIMATE_SOURCES.PROJECT_DEFAULT;
    if (context.ruleId) return ESTIMATE_SOURCES.CATEGORY_DEFAULT;
    return ESTIMATE_SOURCES.FALLBACK;
  }

  return ENGINE_TO_ESTIMATE_SOURCE[engineSource]
    ?? LEGACY_DURATION_TO_ESTIMATE[engineSource]
    ?? ESTIMATE_SOURCES.UNKNOWN;
}

/**
 * @param {EstimateSource|string|null|undefined} estimateSource
 * @returns {string}
 */
export function formatEstimateSourceLabel(estimateSource) {
  switch (estimateSource) {
    case ESTIMATE_SOURCES.USER:
      return 'User';
    case ESTIMATE_SOURCES.KEYWORD_LIBRARY:
      return 'Keyword Library';
    case ESTIMATE_SOURCES.CATEGORY_DEFAULT:
      return 'Category Default';
    case ESTIMATE_SOURCES.PROJECT_DEFAULT:
      return 'Project Default';
    case ESTIMATE_SOURCES.FALLBACK:
      return 'Fallback';
    default:
      return 'Unknown';
  }
}

/**
 * @param {string|null|undefined} confidence
 * @returns {string}
 */
export function formatEstimateConfidenceLabel(confidence) {
  if (confidence === ESTIMATE_CONFIDENCE.HIGH) return 'High';
  if (confidence === ESTIMATE_CONFIDENCE.MEDIUM) return 'Medium';
  if (confidence === ESTIMATE_CONFIDENCE.LOW) return 'Low';
  return confidence ? String(confidence) : 'Unknown';
}

/**
 * @param {string} dateKey YYYY-MM-DD
 * @param {number} minutes Minutes from midnight
 * @returns {string}
 */
export function dateKeyAndMinutesToISO(dateKey, minutes) {
  const safeMinutes = Math.max(0, Math.min(24 * 60 - 1, Math.floor(Number(minutes) || 0)));
  const h = Math.floor(safeMinutes / 60);
  const m = safeMinutes % 60;
  return `${dateKey}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;
}

/**
 * @param {Object} block
 * @returns {{ scheduledStart: string, scheduledEnd: string }|null}
 */
export function scheduledPlacementFromBlock(block) {
  if (!block?.taskId || !block?.dateKey) return null;
  const startMinutes = Number(block.startMinutes);
  const endMinutes = Number(block.endMinutes ?? startMinutes);
  if (!Number.isFinite(startMinutes) || !Number.isFinite(endMinutes)) return null;

  return {
    scheduledStart: dateKeyAndMinutesToISO(block.dateKey, startMinutes),
    scheduledEnd: dateKeyAndMinutesToISO(block.dateKey, endMinutes),
  };
}

/**
 * @param {import('../execution/models/ExecutionTimeline.ts').ExecutionTimeline} timeline
 * @returns {Map<string, { scheduledStart: string, scheduledEnd: string }>}
 */
export function collectScheduledPlacementsFromTimeline(timeline) {
  /** @type {Map<string, { scheduledStart: string, scheduledEnd: string }>} */
  const byTaskId = new Map();

  for (const block of timeline?.blocks ?? []) {
    if (!block.taskId || block.type !== 'TASK') continue;
    const placement = scheduledPlacementFromBlock(block);
    if (!placement) continue;
    byTaskId.set(block.taskId, placement);
  }

  return byTaskId;
}

/**
 * @param {string|null|undefined} actualStart
 * @param {string|null|undefined} actualEnd
 * @returns {number|null}
 */
export function computeActualDurationMinutes(actualStart, actualEnd) {
  if (!actualStart || !actualEnd) return null;
  const start = new Date(actualStart);
  const end = new Date(actualEnd);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const diffMs = end.getTime() - start.getTime();
  if (diffMs <= 0) return null;
  return Math.max(1, Math.round(diffMs / 60000));
}

/**
 * Resolve persisted estimate source from legacy and new field names.
 *
 * @param {Object} task
 * @returns {EstimateSource}
 */
export function resolveEstimateSource(task = {}) {
  if (task.estimateSource) return /** @type {EstimateSource} */ (String(task.estimateSource));

  const legacy = task.durationSource ?? task.duration_source;
  if (legacy === 'USER') return ESTIMATE_SOURCES.USER;
  if (legacy === 'HEURISTIC') return ESTIMATE_SOURCES.KEYWORD_LIBRARY;
  if (legacy === 'DEFAULT') return ESTIMATE_SOURCES.FALLBACK;

  return ESTIMATE_SOURCES.UNKNOWN;
}

/**
 * @param {Object} task
 * @returns {'HIGH'|'MEDIUM'|'LOW'|null}
 */
export function resolveEstimateConfidence(task = {}) {
  const value = task.estimateConfidence
    ?? task.estimate_confidence
    ?? task.durationConfidence
    ?? task.duration_confidence;
  if (value === 'HIGH' || value === 'MEDIUM' || value === 'LOW') return value;
  return null;
}

/**
 * Read-time migration for execution metadata on task documents.
 *
 * @param {Object} task
 * @returns {Object}
 */
export function migrateTaskExecutionMetadata(task = {}) {
  const actualStart = task.actualStart
    ?? task.actual_start
    ?? task.started_at
    ?? task.last_started_at
    ?? null;

  const actualEnd = task.actualEnd
    ?? task.actual_end
    ?? null;

  const completedAt = task.completedAt ?? task.completed_at ?? null;

  let actualDuration = Number.isFinite(Number(task.actualDuration))
    ? Number(task.actualDuration)
    : Number.isFinite(Number(task.actual_duration))
      ? Number(task.actual_duration)
      : null;

  if (actualDuration == null && actualStart && actualEnd) {
    actualDuration = computeActualDurationMinutes(actualStart, actualEnd);
  }

  if (actualDuration == null && Number.isFinite(Number(task.lastActualDuration))) {
    actualDuration = Number(task.lastActualDuration);
  }

  const estimatedDuration = Number.isFinite(Number(task.estimatedDuration))
    ? Number(task.estimatedDuration)
    : Number.isFinite(Number(task.estimated_duration))
      ? Number(task.estimated_duration)
      : null;

  const estimateSource = resolveEstimateSource(task);
  const estimateConfidence = resolveEstimateConfidence(task)
    ?? (estimateSource === ESTIMATE_SOURCES.USER ? ESTIMATE_CONFIDENCE.HIGH : null);

  const estimationErrorMinutes = computeEstimationError(actualDuration, estimatedDuration);

  return {
    ...task,
    estimatedDuration,
    actualDuration,
    estimateSource,
    estimateConfidence,
    scheduledStart: task.scheduledStart ?? task.scheduled_start ?? task.scheduled_start_at ?? null,
    scheduledEnd: task.scheduledEnd ?? task.scheduled_end ?? null,
    actualStart,
    actualEnd,
    completedAt,
    estimationErrorMinutes,
  };
}

/**
 * Capture estimate metadata when persisting a task (no learning applied).
 *
 * @param {Object} task
 * @returns {Object}
 */
export function captureEstimateMetadataForTask(task = {}) {
  const hasUserDuration = Number(task.estimatedDuration) > 0
    && (task.durationSource === 'USER'
      || task.estimateSource === ESTIMATE_SOURCES.USER
      || (!task.durationSource && !task.estimateSource));

  if (hasUserDuration) {
    const minutes = Number(task.estimatedDuration);
    return {
      estimatedDuration: minutes,
      estimateSource: ESTIMATE_SOURCES.USER,
      estimateConfidence: task.estimateConfidence
        ?? task.durationConfidence
        ?? ESTIMATE_CONFIDENCE.HIGH,
      durationSource: 'USER',
      durationConfidence: task.durationConfidence ?? ESTIMATE_CONFIDENCE.HIGH,
    };
  }

  const resolved = resolveTaskDurationMeta({
    title: task.title ?? '',
    estimatedDuration: task.estimatedDuration,
    durationSource: task.durationSource,
    durationConfidence: task.durationConfidence,
    projectId: task.projectId,
  });

  const estimateSource = mapDurationSourceToEstimateSource(resolved.durationSource, {
    ruleId: resolved.ruleId,
    projectContext: resolved.components?.projectContext,
  });

  return {
    estimatedDuration: resolved.minutes,
    estimateSource,
    estimateConfidence: resolved.durationConfidence ?? ESTIMATE_CONFIDENCE.LOW,
    durationSource: resolved.durationSource,
    durationConfidence: resolved.durationConfidence,
    estimatedMinMinutes: resolved.minMinutes,
    estimatedMaxMinutes: resolved.maxMinutes,
    durationReasoning: resolved.reasoning,
  };
}

/**
 * @param {Object} task
 * @param {string} [isoNow]
 * @returns {Object}
 */
export function buildTaskStartMetadata(task = {}, isoNow = new Date().toISOString()) {
  return {
    actualStart: task.actualStart ?? isoNow,
    started_at: isoNow,
    last_started_at: isoNow,
    start_time: task.start_time ?? isoNow,
    status: 'active',
    updatedAt: isoNow,
  };
}

/**
 * @param {Object} task
 * @param {Object} [options]
 * @param {boolean} [options.completed]
 * @param {string} [options.completedAt]
 * @param {string} [options.actualEnd]
 * @returns {Object}
 */
export function buildTaskCompletionMetadata(task = {}, options = {}) {
  const completed = options.completed !== false;
  const now = options.completedAt ?? new Date().toISOString();

  if (!completed) {
    const priorCompletedAt = task.completedAt ?? task.lastCompletedAt ?? null;
    const priorActualEnd = task.actualEnd ?? task.lastActualEnd ?? null;
    const priorActualDuration = task.actualDuration ?? task.lastActualDuration ?? null;
    const priorEstimationError = task.estimationErrorMinutes ?? task.lastEstimationErrorMinutes ?? null;

    return {
      completed: false,
      status: 'pending',
      completedAt: null,
      lastCompletedAt: priorCompletedAt,
      lastActualEnd: priorActualEnd,
      lastActualDuration: priorActualDuration,
      lastEstimationErrorMinutes: priorEstimationError,
      actualEnd: priorActualEnd,
      actualDuration: priorActualDuration,
      estimationErrorMinutes: priorEstimationError,
      updatedAt: now,
    };
  }

  const completedAt = now;
  const actualEnd = options.actualEnd ?? completedAt;
  const actualStart = task.actualStart ?? task.started_at ?? task.last_started_at ?? null;

  let actualDuration = null;
  if (actualStart && actualEnd) {
    actualDuration = computeActualDurationMinutes(actualStart, actualEnd);
  }

  const estimatedDuration = Number.isFinite(Number(task.estimatedDuration))
    ? Number(task.estimatedDuration)
    : null;

  const estimationErrorMinutes = actualDuration != null
    ? computeEstimationError(actualDuration, estimatedDuration)
    : null;

  return {
    completed: true,
    status: 'completed',
    completedAt,
    actualEnd,
    actualDuration,
    estimationErrorMinutes,
    updatedAt: completedAt,
  };
}

/**
 * Serialize execution metadata fields for Firestore.
 *
 * @param {Object} task
 * @returns {Object}
 */
export function serializeExecutionMetadata(task = {}) {
  const migrated = migrateTaskExecutionMetadata(task);
  const analytics = buildEstimationAnalyticsRecord(migrated);

  return {
    estimatedDuration: migrated.estimatedDuration,
    actualDuration: migrated.actualDuration,
    estimateConfidence: migrated.estimateConfidence,
    estimateSource: migrated.estimateSource,
    scheduledStart: migrated.scheduledStart,
    scheduledEnd: migrated.scheduledEnd,
    actualStart: migrated.actualStart,
    actualEnd: migrated.actualEnd,
    completedAt: migrated.completedAt,
    estimationErrorMinutes: analytics.estimationErrorMinutes,
    durationSource: task.durationSource ?? null,
    durationConfidence: task.durationConfidence ?? null,
  };
}

/**
 * Debug-friendly execution summary for a persisted task.
 *
 * @param {Object} task
 * @returns {Object}
 */
export function buildExecutionMetadataDebug(task = {}) {
  const migrated = migrateTaskExecutionMetadata(task);
  const analytics = buildEstimationAnalyticsRecord(migrated);

  return {
    estimatedMinutes: migrated.estimatedDuration,
    actualMinutes: migrated.actualDuration,
    estimateSource: migrated.estimateSource,
    estimateSourceLabel: formatEstimateSourceLabel(migrated.estimateSource),
    estimateConfidence: migrated.estimateConfidence,
    estimateConfidenceLabel: formatEstimateConfidenceLabel(migrated.estimateConfidence),
    estimationErrorMinutes: analytics.estimationErrorMinutes,
    estimationErrorLabel: formatEstimationError(analytics.estimationErrorMinutes),
    scheduledStart: migrated.scheduledStart,
    scheduledEnd: migrated.scheduledEnd,
    actualStart: migrated.actualStart,
    actualEnd: migrated.actualEnd,
    completedAt: migrated.completedAt,
  };
}
