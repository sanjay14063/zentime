import { enrichTasksWithBlocking } from '../../services/executionOrdering.js';
import {
  normalizeExecutionIntensity,
  resolveIntensitySchedulingConfig,
} from '../config/executionIntensityProfiles.js';
import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import { toLocalDateKey } from '../utils/dates.js';
import { getLocalDateAndTime } from './normalizers/helpers.js';
import { normalizeAllCommitments } from './normalizers/normalizeCommitment.js';
import { normalizeExecutionProject } from './normalizers/normalizeProject.js';
import {
  normalizeExecutionPreferences,
  normalizeExecutionSettings,
  settingsToConstraints,
} from './normalizers/normalizeSettings.js';
import { normalizeExecutionTask } from './normalizers/normalizeTask.js';
import {
  buildBufferCommitments,
  deriveExecutionWindowsByDay,
} from './deriveExecutionWindow.js';
import { horizonDateKeys } from '../scheduling/utils.js';
import { resolvePlanningHorizon } from '../scheduling/planningHorizon.js';

/**
 * @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext
 */

/**
 * @typedef {Object} BuildExecutionContextInput
 * @property {unknown[]} [tasks]
 * @property {unknown[]} [projects]
 * @property {unknown[]} [commitments]
 * @property {unknown[]} [recurringAnchors]
 * @property {unknown[]} [oneOffEvents]
 * @property {unknown[]} [timetableBlocks]
 * @property {unknown[]} [googleCalendarEvents]
 * @property {unknown[]} [microsoftCalendarEvents]
 * @property {unknown[]} [stableBlocks]
 * @property {unknown[]} [completedTasks]
 * @property {Date|string|number} [now]
 * @property {string} [timezone]
 * @property {Record<string, unknown>} [settings]
 * @property {Record<string, unknown>} [schedulingConfig] Partial session/recovery overrides
 * @property {Record<string, unknown>} [preferences]
 * @property {string} [planFromDate]
 * @property {number} [horizonDays]
 * @property {unknown[]} [energyProfiles]
 */

/**
 * Gather tasks, projects, commitments, calendar events, clock, timezone,
 * settings, and preferences into a canonical ExecutionContext.
 *
 * Does not run validation — call `validateExecutionContext()` separately.
 *
 * @param {BuildExecutionContextInput} input
 * @returns {ExecutionContext}
 */
export function buildExecutionContext(input = {}) {
  const timezone = String(
    input.timezone ??
    input.preferences?.timezone ??
    Intl.DateTimeFormat().resolvedOptions().timeZone ??
    'UTC'
  );

  const now = input.now instanceof Date
    ? input.now
    : input.now
      ? new Date(input.now)
      : new Date();

  const { dateKey: currentDate, timeMinutes: currentTimeMinutes } = getLocalDateAndTime(now, timezone);
  const planFromDate = input.planFromDate ?? currentDate;
  const horizonDays = Number(input.horizonDays ?? 7);

  const settings = normalizeExecutionSettings(input.settings);
  settings.executionIntensity = normalizeExecutionIntensity(settings.executionIntensity);
  const preferences = normalizeExecutionPreferences({
    ...input.preferences,
    energyProfiles: input.energyProfiles ?? input.preferences?.energyProfiles,
    executionWindowProfiles: input.executionWindowProfiles ?? input.preferences?.executionWindowProfiles,
  }, timezone);
  const constraints = settingsToConstraints(settings, preferences);

  const projects = (input.projects ?? []).map((p) =>
    normalizeExecutionProject(/** @type {Record<string, unknown>} */ (p))
  );

  const projectsMap = new Map(projects.map((p) => [p.id, p]));

  const rawTasks = (input.tasks ?? []).map((t) =>
    normalizeExecutionTask(/** @type {Record<string, unknown>} */ (t))
  );

  const enrichedRaw = enrichTasksWithBlocking(
    rawTasks.map((task) => ({
      ...task,
      completed: task.status === 'completed',
      title: task.title,
      projectId: task.projectId,
      sortOrder: null,
    })),
    projectsMap
  );

  /** @type {import('../models/ExecutionTask.ts').ExecutionTask[]} */
  const tasks = enrichedRaw.map((task) => normalizeExecutionTask(task));

  const commitments = normalizeAllCommitments(
    {
      commitments: input.commitments,
      recurringAnchors: input.recurringAnchors,
      oneOffEvents: input.oneOffEvents,
      timetableBlocks: input.timetableBlocks,
      googleCalendarEvents: input.googleCalendarEvents,
      microsoftCalendarEvents: input.microsoftCalendarEvents,
    },
    planFromDate,
    horizonDays
  );

  const executionWindowsByDay = deriveExecutionWindowsByDay(
    commitments,
    horizonDateKeys(planFromDate, horizonDays),
    settings
  );

  /** @type {import('../models/Commitment.ts').Commitment[]} */
  const bufferCommitments = [];
  for (const window of executionWindowsByDay.values()) {
    bufferCommitments.push(...buildBufferCommitments(window));
  }

  const allCommitments = [...commitments, ...bufferCommitments];
  const intensityBundle = resolveIntensitySchedulingConfig(settings.executionIntensity);
  const schedulingConfig = resolveSchedulingConfig({
    ...intensityBundle.configOverrides,
    ...(input.schedulingConfig ?? input.settings?.schedulingConfig),
    executionIntensity: intensityBundle.profile,
  });

  const horizon = resolvePlanningHorizon({
    tasks,
    commitments: allCommitments,
    constraints,
    schedulingConfig,
    planFromDate,
    horizonDays,
    stableBlocks: input.stableBlocks ?? [],
    asOf: now.toISOString(),
    timezone,
    projects,
    preferences,
    settings,
    currentDate,
    currentTimeMinutes,
    executionWindowsByDay,
  });

  return {
    tasks,
    commitments: allCommitments,
    constraints,
    schedulingConfig,
    planFromDate,
    horizonDays,
    stableBlocks: /** @type {import('../models/ExecutionBlock.ts').ExecutionBlock[]} */ (
      input.stableBlocks ?? []
    ),
    asOf: now.toISOString(),
    timezone,
    projects,
    preferences,
    settings,
    currentDate,
    currentTimeMinutes,
    executionWindowsByDay,
    ...horizon,
  };
}

export { toLocalDateKey };
