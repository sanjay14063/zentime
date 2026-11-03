import {
  captureEstimateMetadataForTask,
  migrateTaskExecutionMetadata,
  serializeExecutionMetadata,
} from './taskExecutionMetadata.js';
import { normalizeDescription, normalizeSubtasks, serializeSubtasks } from './subtasks.js';
import { normalizeUserPriority } from './priorityEngine.js';
import { normalizeRigidityLevel } from '../execution/scheduling/conflictPolicy.js';

export const TASK_STATUS = {
  PENDING: 'pending',
  SCHEDULED: 'scheduled',
  ACTIVE: 'active',
  COMPLETED: 'completed',
  SKIPPED: 'skipped',
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export const timeStringToMinutes = (time = '00:00') => {
  if (typeof time !== 'string' || !time.includes(':')) return 0;
  const [h, m] = time.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return clamp((h * 60) + m, 0, 24 * 60);
};

export const minutesToTimeString = (minutes = 0) => {
  const safe = clamp(Math.floor(minutes), 0, 24 * 60);
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

/** Display-only rounding — does not mutate stored schedule values. */
export const roundMinutesForDisplay = (minutes = 0, step = 1) => {
  const safe = clamp(Math.floor(minutes), 0, 24 * 60);
  const rounded = Math.round(safe / Math.max(1, step)) * Math.max(1, step);
  return clamp(rounded, 0, 24 * 60);
};

export const formatDisplayTime = (minutes = 0, step = 1) =>
  minutesToTimeString(roundMinutesForDisplay(minutes, step));

export const formatDisplayTimeRange = (startMinutes, endMinutes, step = 1) => {
  const start = roundMinutesForDisplay(startMinutes, step);
  const end = Math.max(start, roundMinutesForDisplay(endMinutes, step));
  return `${formatDisplayTime(start, step)}–${formatDisplayTime(end, step)}`;
};

const normalizeTags = (task) => {
  if (Array.isArray(task.tags)) {
    return task.tags.map((t) => String(t).trim()).filter(Boolean);
  }
  if (typeof task.tags === 'string' && task.tags.trim()) {
    return task.tags.split(',').map((t) => t.trim()).filter(Boolean);
  }
  return [];
};

export const normalizeTaskFromDb = (task = {}) => {
  const deadline = task.deadline || task.hardDeadline || task.softDeadline || null;
  const difficulty = (task.difficulty || task.perceivedDifficulty || task.estimatedEffort || 'medium').toLowerCase();
  const status = task.status || (task.completed ? TASK_STATUS.COMPLETED : TASK_STATUS.PENDING);
  const tags = normalizeTags(task);

  const base = {
    ...task,
    id: task.id,
    title: task.title || '',
    priority: normalizeUserPriority(task.priority ?? task.personalImportance, 3),
    difficulty: ['low', 'medium', 'high'].includes(difficulty) ? difficulty : 'medium',
    estimatedDuration: Number.isFinite(Number(task.estimatedDuration ?? task.estimated_duration))
      ? Number(task.estimatedDuration ?? task.estimated_duration)
      : null,
    deadline,
    status,
    rawInput: task.rawInput ?? task.raw_input ?? null,
    completed: status === TASK_STATUS.COMPLETED,
    deleted: task.deleted === true,
    deletedAt: task.deletedAt ? String(task.deletedAt) : null,
    projectId: task.projectId || null,
    sortOrder: Number.isFinite(Number(task.sortOrder))
      ? Number(task.sortOrder)
      : Number.isFinite(Number(task.projectOrder))
        ? Number(task.projectOrder)
        : null,
    tags,
    description: normalizeDescription(task.description),
    subtasks: normalizeSubtasks(task.subtasks),
  };

  return migrateTaskExecutionMetadata(base);
};

export const serializeTaskForDb = (task = {}, userId) => {
  if (typeof userId !== 'string' || userId.trim().length === 0) {
    throw new Error('Authenticated user id is required to save a task.');
  }
  const ownerId = userId.trim();
  const normalized = normalizeTaskFromDb(task);
  const isUserProvided = (
    task.durationSource === 'USER'
    || task.estimateSource === 'USER'
    || normalized.estimateSource === 'USER'
  );

  /** @type {Object} */
  let estimateMeta;

  if (isUserProvided && Number(normalized.estimatedDuration) > 0) {
    estimateMeta = {
      estimatedDuration: normalized.estimatedDuration,
      estimateSource: 'USER',
      estimateConfidence: normalized.estimateConfidence ?? 'HIGH',
      durationSource: 'USER',
      durationConfidence: normalized.estimateConfidence ?? 'HIGH',
    };
  } else if (
    normalized.estimateSource
    && normalized.estimateSource !== 'UNKNOWN'
    && Number(normalized.estimatedDuration) > 0
  ) {
    estimateMeta = {
      estimatedDuration: normalized.estimatedDuration,
      estimateSource: normalized.estimateSource,
      estimateConfidence: normalized.estimateConfidence,
      durationSource: task.durationSource ?? null,
      durationConfidence: task.durationConfidence ?? normalized.estimateConfidence,
    };
  } else {
    estimateMeta = captureEstimateMetadataForTask({
      ...normalized,
      ...task,
      title: normalized.title,
      projectId: normalized.projectId,
    });
  }

  const executionMeta = serializeExecutionMetadata({
    ...normalized,
    ...task,
    ...estimateMeta,
    completedAt: normalized.status === TASK_STATUS.COMPLETED
      ? (task.completedAt || normalized.completedAt || new Date().toISOString())
      : null,
    actualDuration: task.actualDuration ?? normalized.actualDuration ?? null,
    actualStart: task.actualStart ?? normalized.actualStart ?? null,
    actualEnd: task.actualEnd ?? normalized.actualEnd ?? null,
    scheduledStart: task.scheduledStart ?? normalized.scheduledStart ?? null,
    scheduledEnd: task.scheduledEnd ?? normalized.scheduledEnd ?? null,
  });

  return {
    userId: ownerId,
    title: normalized.title,
    priority: normalized.priority,
    difficulty: normalized.difficulty,
    deadline: normalized.deadline,
    status: normalized.status || TASK_STATUS.PENDING,
    rawInput: normalized.rawInput || null,
    completed: normalized.status === TASK_STATUS.COMPLETED,
    deleted: normalized.deleted === true,
    deletedAt: normalized.deleted ? (task.deletedAt || normalized.deletedAt || new Date().toISOString()) : null,
    updatedAt: new Date().toISOString(),
    createdAt: task.createdAt || new Date().toISOString(),
    projectId: task.projectId || null,
    sortOrder: Number.isFinite(Number(task.sortOrder)) ? Number(task.sortOrder) : null,
    tags: Array.isArray(normalized.tags) ? normalized.tags : normalizeTags(task),
    description: normalized.description || null,
    subtasks: serializeSubtasks(normalized.subtasks),
    priorityScore: Number(task.priorityScore || 0),
    urgencyScore: Number(task.urgencyScore || task.urgency_score || 0),
    missed_count: Number(task.missed_count || 0),
    delayed_count: Number(task.delayed_count || 0),
    consecutive_misses: Number(task.consecutive_misses || 0),
    ...executionMeta,
  };
};

export const normalizeTimetableBlock = (block = {}) => {
  const startMinutes = Number(block.startMinutes ?? block.startTime ?? 0);
  const endMinutes = Number(block.endMinutes ?? block.endTime ?? startMinutes);
  return {
    ...block,
    id: block.id,
    taskId: block.taskId || block.linkedTaskId || null,
    name: block.name || block.title || '',
    startMinutes,
    endMinutes,
    duration: endMinutes - startMinutes,
    priority: Number(block.priority ?? 3),
    difficulty: block.difficulty || 'medium',
    type: block.type || 'scheduled',
  };
};

export const normalizeAnchor = (anchor = {}) => {
  const startMinutes = Number(anchor.startMinutes ?? timeStringToMinutes(anchor.startTime || '00:00'));
  const endMinutes = Number(anchor.endMinutes ?? timeStringToMinutes(anchor.endTime || '00:00'));
  return {
    ...anchor,
    startMinutes,
    endMinutes,
    durationMinutes: Number(anchor.durationMinutes ?? Math.max(0, endMinutes - startMinutes)),
    rigidityLevel: normalizeRigidityLevel(anchor.rigidityLevel),
  };
};
