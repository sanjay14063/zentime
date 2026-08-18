import {
  clampPriority,
  difficultyToEnergy,
  normalizeTaskStatus,
} from './helpers.js';
import { resolveTaskDurationMeta } from '../../duration/estimateDuration.js';
import { getEffectiveTaskDuration } from '../../../services/subtasks.js';

/**
 * @typedef {import('../../models/ExecutionTask.ts').ExecutionTask} ExecutionTask
 */

/**
 * @param {Record<string, unknown>} raw
 * @returns {ExecutionTask}
 */
export function normalizeExecutionTask(raw = {}) {
  const id = String(raw.id ?? raw.taskId ?? '');
  const dependsOnRaw = raw.dependsOn ?? raw.depends_on;
  const dependsOn = Array.isArray(dependsOnRaw)
    ? dependsOnRaw.map(String).filter(Boolean)
    : dependsOnRaw
      ? [String(dependsOnRaw)]
      : [];

  const explicitDuration = Number(
    raw.estimatedMinutes ??
    raw.estimatedDuration ??
    raw.estimated_duration ??
    raw.durationMinutes
  );
  const hasExplicitDuration = Number.isFinite(explicitDuration) && explicitDuration > 0;

  const rawSource = raw.durationSource ?? raw.duration_source;
  const rawConfidence = raw.durationConfidence ?? raw.duration_confidence;

  /** @type {import('../../models/DurationMeta.ts').ResolvedDuration} */
  let resolved;

  if (hasExplicitDuration && (!rawSource || rawSource === 'USER')) {
    resolved = {
      minutes: explicitDuration,
      durationSource: 'USER',
      durationConfidence: 'HIGH',
      sourceLabel: 'User Provided',
    };
  } else if (hasExplicitDuration && rawSource) {
    resolved = {
      minutes: explicitDuration,
      durationSource: /** @type {import('../../models/DurationMeta.ts').DurationSourceType} */ (String(rawSource)),
      durationConfidence: /** @type {import('../../models/DurationMeta.ts').DurationConfidence} */ (
        rawConfidence ? String(rawConfidence) : 'MEDIUM'
      ),
      sourceLabel: 'Estimate',
    };
  } else {
    resolved = resolveTaskDurationMeta({
      title: String(raw.title ?? raw.name ?? 'Untitled task'),
      meetingMinutes: Number(raw.meetingMinutes ?? raw.meeting_minutes),
      projectId: raw.projectId ? String(raw.projectId) : null,
      durationCalibration: raw.durationCalibration,
    });
  }

  const hasSubtaskDurations = Array.isArray(raw.subtasks) && raw.subtasks.some(
    (s) => !s.completed && Number(s.estimatedDuration ?? s.estimated_duration) > 0
  );
  const effectiveFromSubtasks = getEffectiveTaskDuration(raw);
  const estimatedMinutes = hasSubtaskDurations && effectiveFromSubtasks != null
    ? effectiveFromSubtasks
    : resolved.minutes;

  return {
    id,
    title: String(raw.title ?? raw.name ?? 'Untitled task'),
    estimatedMinutes,
    estimatedMinMinutes: resolved.minMinutes,
    estimatedMaxMinutes: resolved.maxMinutes,
    durationReasoning: resolved.reasoning,
    durationSource: resolved.durationSource,
    durationConfidence: resolved.durationConfidence,
    needsDuration: false,
    priority: clampPriority(raw.priority ?? raw.personalImportance ?? 3),
    projectId: raw.projectId ? String(raw.projectId) : null,
    energy: difficultyToEnergy(raw.energy ?? raw.difficulty),
    dueDate: (raw.dueDate ?? raw.deadline ?? raw.hardDeadline ?? raw.softDeadline)
      ? String(raw.dueDate ?? raw.deadline ?? raw.hardDeadline ?? raw.softDeadline)
      : null,
    status: normalizeTaskStatus(raw.status, raw.completed),
    urgencyScore: Number(raw.urgencyScore ?? raw.urgency_score ?? 0) || undefined,
    cognitiveLoadScore: Number(raw.cognitiveLoadScore ?? raw.cognitive_load_score ?? 0) || undefined,
    procrastinationScore: Number(raw.procrastinationScore ?? raw.procrastination_score ?? 0) || undefined,
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    createdAt: raw.createdAt ? String(raw.createdAt) : undefined,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
    dependsOn: dependsOn.length > 0 ? dependsOn : undefined,
    isBlocked: Boolean(raw.isBlocked),
    blockedByTaskId: raw.blockedByTaskId ? String(raw.blockedByTaskId) : null,
    blockedByTitle: raw.blockedByTitle ? String(raw.blockedByTitle) : null,
    blockedReason: raw.blockedReason ? String(raw.blockedReason) : null,
    earliestStartDate: parseOptionalDate(raw.earliestStartDate ?? raw.earliest_start_date),
    latestFinishDate: parseOptionalDate(raw.latestFinishDate ?? raw.latest_finish_date),
    earliestStartMinutes: parseOptionalMinutes(raw.earliestStartMinutes ?? raw.earliest_start),
    latestFinishMinutes: parseOptionalMinutes(raw.latestFinishMinutes ?? raw.latest_finish),
    estimateSource: raw.estimateSource ? String(raw.estimateSource) : undefined,
    estimateConfidence: raw.estimateConfidence ? String(raw.estimateConfidence) : undefined,
    actualDuration: parseOptionalNumber(raw.actualDuration ?? raw.actual_duration),
    scheduledStart: raw.scheduledStart ? String(raw.scheduledStart) : undefined,
    scheduledEnd: raw.scheduledEnd ? String(raw.scheduledEnd) : undefined,
    actualStart: raw.actualStart ? String(raw.actualStart) : undefined,
    actualEnd: raw.actualEnd ? String(raw.actualEnd) : undefined,
    completedAt: raw.completedAt ? String(raw.completedAt) : undefined,
    estimationErrorMinutes: parseOptionalNumber(raw.estimationErrorMinutes ?? raw.estimation_error_minutes),
  };
}

/**
 * @param {unknown} value
 * @returns {number|null|undefined}
 */
function parseOptionalNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * @param {unknown} value
 * @returns {string|null|undefined}
 */
function parseOptionalDate(value) {
  if (value == null || value === '') return null;
  return String(value);
}

/**
 * @param {unknown} value
 * @returns {number|null|undefined}
 */
function parseOptionalMinutes(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
