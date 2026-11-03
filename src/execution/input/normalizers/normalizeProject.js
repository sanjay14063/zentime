import {
  normalizePreferredWorkingTimes,
  normalizeProjectPriority,
  normalizeSchedulingPreference,
  normalizeWeeklyTimeTargetMinutes,
} from '../../../services/projectModel.js';
import { normalizeProjectColor } from '../../../services/projectColor.js';

/**
 * @typedef {import('../../models/ExecutionProject.ts').ExecutionProject} ExecutionProject
 */

/**
 * @param {Record<string, unknown>} raw
 * @returns {ExecutionProject}
 */
export function normalizeExecutionProject(raw = {}) {
  const taskIds = Array.isArray(raw.taskIds)
    ? raw.taskIds.map(String)
    : Array.isArray(raw.tasks)
      ? raw.tasks.map(String)
      : [];

  const mode = String(raw.executionMode || 'independent').toLowerCase();

  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? raw.title ?? 'Untitled project'),
    executionMode: mode === 'sequential' ? 'sequential' : 'independent',
    taskIds,
    priority: normalizeProjectPriority(raw.priority),
    deadline: raw.deadline ? String(raw.deadline) : null,
    weeklyTimeTargetMinutes: normalizeWeeklyTimeTargetMinutes(raw.weeklyTimeTargetMinutes),
    preferredWorkingTimes: normalizePreferredWorkingTimes(raw.preferredWorkingTimes),
    schedulingPreference: normalizeSchedulingPreference(raw.schedulingPreference),
    archived: raw.archived === true,
    color: normalizeProjectColor(raw.color),
  };
}
