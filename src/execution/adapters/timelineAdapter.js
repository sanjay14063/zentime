import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { normalizeTimetableBlock } from '../../services/normalization.js';
import { getDayScheduleFromWeekly, getWeekBlocksFromPlan } from '../../services/weeklyPlanUtils.js';
import { clippedMinutes, horizonDateKeys } from '../scheduling/utils.js';
import { getDailyCapacityMinutes } from '../scheduling/heuristics.js';
import { getTaskExplanation, formatSchedulingWhy } from '../explain/buildScheduleExplainability.js';
import {
  deriveExecutionBlockAwareness,
  getNextTaskBlockFromTimeline as getNextTaskBlock,
} from './executionBlockAwareness.js';

export { deriveExecutionBlockAwareness };

/** @typedef {import('../engine/runSchedule.js').ScheduleResult} ScheduleResult */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */

/**
 * @param {string} dateKey
 * @returns {number}
 */
function dayOfWeekFromDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

/**
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @param {Map<string, import('../models/ExecutionTask.ts').ExecutionTask>} taskById
 * @param {import('../models/ScheduleExplainability.ts').ScheduleExplainability} [explainability]
 */
function taskBlockToLegacy(block, taskById, explainability) {
  const task = block.taskId ? taskById.get(block.taskId) : null;
  const dateKey = block.dateKey;
  const explanation = explainability
    ? getTaskExplanation(explainability, block.taskId, block.id)
    : undefined;

  return normalizeTimetableBlock({
    id: block.id,
    taskId: block.taskId,
    name: block.title || task?.title || 'Task',
    startMinutes: block.startMinutes,
    endMinutes: block.endMinutes,
    priority: task?.priority ?? 3,
    difficulty: task?.energy === 'high' ? 'high' : task?.energy === 'low' ? 'low' : 'medium',
    type: 'scheduled',
    sourceType: 'task',
    layer: 'generated',
    isGeneratedSchedule: true,
    readOnly: true,
    dateKey,
    day: dayOfWeekFromDateKey(dateKey),
    why: formatSchedulingWhy(explanation),
    scheduleExplanation: explanation ?? null,
    // Which work session this block belongs to, so the UI can present batched
    // tasks as one stretch of work rather than unrelated blocks.
    sessionId: block.sessionId ?? null,
    sessionKind: block.sessionKind ?? null,
    positionInSession: block.positionInSession ?? null,
    sessionTaskCount: block.sessionTaskCount ?? null,
  });
}

/**
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 */
function commitmentBlockToLegacy(block) {
  const dateKey = block.dateKey;
  const sourceType = block.source?.includes('google') ? 'calendar' : 'commitment';
  const title = block.title || 'Commitment';

  return normalizeTimetableBlock({
    id: block.id,
    commitmentId: block.commitmentId,
    name: block.continuedFromPreviousDay ? `${title} (cont.)` : title,
    startMinutes: block.startMinutes,
    endMinutes: block.endMinutes,
    priority: 0,
    difficulty: 'low',
    type: 'scheduled',
    sourceType,
    layer: 'fixed',
    readOnly: true,
    dateKey,
    day: dayOfWeekFromDateKey(dateKey),
    category: block.category ?? null,
    overnightGroupId: block.overnightGroupId ?? null,
    continuesNextDay: Boolean(block.continuesNextDay),
    continuedFromPreviousDay: Boolean(block.continuedFromPreviousDay),
  });
}

/** Human labels for the recovery the scheduler books between sessions. */
const RECOVERY_TITLES = {
  micro: 'Short break',
  medium: 'Recovery break',
  long: 'Longer recovery',
  lunch: 'Lunch',
};

/**
 * Recovery and lunch, shown so the day reads as a realistic sequence of work and
 * rest rather than blocks separated by unexplained gaps.
 *
 * These are not tasks: `type: 'recovery'` keeps them clear of everything the UI
 * gates on `type === 'scheduled'` (focus sessions, execution state, "Now" badges),
 * and they carry no `taskId`.
 *
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 */
function recoveryBlockToLegacy(block) {
  const dateKey = block.dateKey;
  const kind = block.recoveryKind ?? (block.type === ExecutionBlockType.BREAK ? 'medium' : 'micro');

  return normalizeTimetableBlock({
    id: block.id,
    taskId: null,
    name: block.title || RECOVERY_TITLES[kind] || 'Break',
    startMinutes: block.startMinutes,
    endMinutes: block.endMinutes,
    priority: 0,
    difficulty: 'low',
    type: 'recovery',
    sourceType: kind === 'lunch' ? 'lunch' : 'recovery',
    layer: 'recovery',
    recoveryKind: kind,
    afterSessionId: block.afterSessionId ?? null,
    readOnly: true,
    dateKey,
    day: dayOfWeekFromDateKey(dateKey),
  });
}

/**
 * Build legacy weekly plan shape from an ExecutionTimeline.
 *
 * @param {ScheduleResult} scheduleResult
 * @param {Record<string, unknown>} [legacyInput]
 */
export function toLegacyWeeklyPlan(scheduleResult, legacyInput = {}) {
  const {
    timeline,
    context,
    unscheduledTasks,
    deferredTasks,
    tasksNeedingDuration,
    explainability,
  } = scheduleResult;
  const taskById = new Map(context.tasks.map((t) => [t.id, t]));
  const dateKeys = horizonDateKeys(context.planFromDate, timeline.horizonDays);

  /** @type {Record<string, unknown>} */
  const days = {};
  /** @type {unknown[]} */
  const allFixed = [];
  /** @type {unknown[]} */
  const allGenerated = [];
  /** @type {Set<string>} */
  const allocatedTaskIds = new Set();

  let weeklyScheduledMinutes = 0;

  for (const dateKey of dateKeys) {
    const dayBlocks = timeline.blocks.filter((b) => b.dateKey === dateKey);
    const fixedBlocks = dayBlocks
      .filter((b) => b.type === ExecutionBlockType.COMMITMENT)
      .map(commitmentBlockToLegacy);
    const generatedBlocks = dayBlocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .map((b) => taskBlockToLegacy(b, taskById, scheduleResult.explainability));
    const recoveryBlocks = dayBlocks
      .filter((b) => b.type === ExecutionBlockType.BREAK || b.type === ExecutionBlockType.BUFFER)
      .map(recoveryBlockToLegacy);

    generatedBlocks.forEach((b) => {
      if (b.taskId) allocatedTaskIds.add(b.taskId);
    });

    const focusMinutes = generatedBlocks.reduce(
      (sum, b) => sum + (b.endMinutes - b.startMinutes),
      0
    );
    weeklyScheduledMinutes += focusMinutes;

    // Overnight commitments can sit partly or wholly outside working hours, so
    // only the overlapping portion consumes the day's available time.
    const workingHours = context.constraints.workingHours;
    const commitmentMinutes = clippedMinutes(
      fixedBlocks,
      workingHours.startMinutes,
      workingHours.endMinutes
    );
    const rawAvailable = (workingHours.endMinutes - workingHours.startMinutes) - commitmentMinutes;
    const focusCapacity = getDailyCapacityMinutes(Math.max(0, rawAvailable), dateKey);

    const timetable = [...fixedBlocks, ...generatedBlocks, ...recoveryBlocks]
      .sort((a, b) => a.startMinutes - b.startMinutes);

    days[dateKey] = {
      dateKey,
      dayOfWeek: dayOfWeekFromDateKey(dateKey),
      fixedBlocks,
      generatedBlocks,
      recoveryBlocks,
      scheduledTasks: generatedBlocks,
      scheduledCommitments: fixedBlocks,
      timetable,
      diagnostics: {
        date: dateKey,
        fixedCount: fixedBlocks.length,
        generatedCount: generatedBlocks.length,
        recoveryCount: recoveryBlocks.length,
        recoveryMinutes: recoveryBlocks.reduce((sum, b) => sum + (b.endMinutes - b.startMinutes), 0),
        focusMinutes,
        focusCapacity,
        idealTarget: Math.round(focusCapacity * 0.75),
        blockCount: generatedBlocks.length,
      },
    };

    allFixed.push(...fixedBlocks);
    allGenerated.push(...generatedBlocks);
  }

  const blockedTasks = context.tasks
    .filter((t) => t.isBlocked && t.status !== 'completed')
    .map((t) => ({
      id: t.id,
      title: t.title,
      blockedByTaskId: t.blockedByTaskId ?? null,
      blockedByTitle: t.blockedByTitle ?? null,
      blockedReason: t.blockedReason ?? 'Blocked by project order.',
    }));

  const seenUnscheduled = new Set();
  /** @type {Array<{ taskId: string, title: string, reason: string, bucket: string }>} */
  const legacyUnscheduled = [];

  /**
   * @param {import('../models/ExecutionTask.ts').ExecutionTask} task
   * @returns {{ bucket: string, reason: string }}
   */
  function resolveLegacyUnscheduledMeta(task) {
    const explanation = explainability?.taskExplanations?.[task.id];
    const isDeferred = deferredTasks.some((t) => t.id === task.id);
    const needsDuration = tasksNeedingDuration?.some((t) => t.id === task.id)
      || explanation?.status === 'needs_duration'
      || !(task.estimatedMinutes > 0);

    if (task.isBlocked || isDeferred) {
      return {
        bucket: 'blocked',
        reason: explanation?.summary
          || task.blockedReason
          || explanation?.schedulingReasons?.[0]
          || 'Blocked until dependency completes.',
      };
    }

    if (needsDuration) {
      return {
        bucket: 'needs_duration',
        reason: explanation?.summary || 'Needs a valid duration before scheduling.',
      };
    }

    return {
      bucket: 'unscheduled',
      reason: explanation?.summary
        || explanation?.schedulingReasons?.[0]
        || 'No valid window within the planning horizon.',
    };
  }

  for (const task of unscheduledTasks) {
    if (seenUnscheduled.has(task.id)) continue;
    seenUnscheduled.add(task.id);

    const { bucket, reason } = resolveLegacyUnscheduledMeta(task);

    legacyUnscheduled.push({
      taskId: task.id,
      title: task.title,
      reason,
      bucket,
    });
  }

  const backlogTasks = legacyUnscheduled.filter((t) => t.bucket === 'unscheduled');
  const needsDurationTasks = [];
  const todayKey = context.currentDate;
  const todayBlocks = days[todayKey]?.generatedBlocks?.length ?? 0;
  const weeklyTargetMinutes = dateKeys.reduce(
    (sum, key) => sum + (days[key]?.diagnostics?.focusCapacity ?? 0),
    0
  );

  /** @type {Array<{ type: string, message: string, severity: string }>} */
  const warnings = [];
  if (backlogTasks.length > 0) {
    warnings.push({
      type: 'backlog',
      message: `${backlogTasks.length} task${backlogTasks.length === 1 ? '' : 's'} could not be scheduled this week.`,
      severity: 'low',
    });
  }

  return {
    weekStart: dateKeys[0],
    weekEnd: dateKeys[dateKeys.length - 1],
    days,
    dateKeys,
    fixedBlocks: allFixed,
    generatedBlocks: allGenerated,
    unscheduledTasks: legacyUnscheduled,
    backlogTasks,
    needsDurationTasks,
    blockedTasks,
    allocatedTaskIds: [...allocatedTaskIds],
    strategy: {
      recommendation: backlogTasks.length
        ? `${allocatedTaskIds.size} tasks scheduled (${Math.round(weeklyScheduledMinutes / 60)}h). ${backlogTasks.length} remain unscheduled.`
        : todayBlocks > 0
          ? `Today has ${todayBlocks} focus block${todayBlocks === 1 ? '' : 's'}. Work is balanced for sustainable progress.`
          : `Week plan ready — ${allocatedTaskIds.size} focus blocks with intentional pacing.`,
      scheduledTaskCount: allocatedTaskIds.size,
      unscheduledTaskIds: legacyUnscheduled.map((t) => t.taskId),
      backlogTaskIds: backlogTasks.map((t) => t.taskId),
      todayBlockCount: todayBlocks,
      weeklyTargetMinutes,
      weeklyScheduledMinutes,
      weeklyTargetHours: Math.round(weeklyTargetMinutes / 60),
      weeklyScheduledHours: Math.round(weeklyScheduledMinutes / 60),
      qualityScore: allocatedTaskIds.size > 0 ? 75 : 50,
    },
    warnings,
    diagnostics: {
      taskCount: context.tasks.length,
      blockedTaskCount: blockedTasks.length,
      scheduledTaskCount: allocatedTaskIds.size,
      unscheduledTaskCount: legacyUnscheduled.length,
      qualityScore: allocatedTaskIds.size > 0 ? 75 : 50,
      blockedTasks,
      unscheduledTasks: legacyUnscheduled,
      distribution: dateKeys.map((k) => ({
        date: k,
        blocks: days[k]?.generatedBlocks?.length ?? 0,
        minutes: days[k]?.diagnostics?.focusMinutes ?? 0,
        idealTarget: days[k]?.diagnostics?.idealTarget ?? 0,
      })),
      engine: 'execution-v1',
      legacyInput: Boolean(legacyInput.weekStart || legacyInput.targetDate),
    },
  };
}

/**
 * Build legacy day schedule (generateSchedule output slice).
 *
 * @param {ScheduleResult} scheduleResult
 * @param {Date|string} targetDate
 * @param {Record<string, unknown>} [legacyInput]
 */
export function toLegacyDaySchedule(scheduleResult, targetDate, legacyInput = {}) {
  const weeklyPlan = toLegacyWeeklyPlan(scheduleResult, legacyInput);
  return getDayScheduleFromWeekly(weeklyPlan, targetDate);
}

/**
 * Build Timetable weekBlocks from schedule result.
 *
 * @param {ScheduleResult} scheduleResult
 * @param {Record<string, unknown>} [legacyInput]
 */
export function toWeekBlocks(scheduleResult, legacyInput = {}) {
  const weeklyPlan = toLegacyWeeklyPlan(scheduleResult, legacyInput);
  return getWeekBlocksFromPlan(weeklyPlan);
}

/**
 * Extract the next schedulable task block from today's timeline.
 *
 * @param {ExecutionTimeline} timeline
 * @param {string} currentDate
 * @param {number} [nowMinutes]
 */
export function getNextTaskBlockFromTimeline(timeline, currentDate, nowMinutes = null) {
  const now = nowMinutes ?? ((new Date().getHours() * 60) + new Date().getMinutes());
  return getNextTaskBlock(timeline, currentDate, now);
}

/**
 * Adapt a Timeline into a UI-friendly view model.
 * @param {ExecutionTimeline} timeline
 */
export function toTimelineViewModel(timeline) {
  return {
    planFromDate: timeline.planFromDate,
    horizonDays: timeline.horizonDays,
    days: timeline.days.map((day) => ({
      dateKey: day.dateKey,
      isToday: day.isToday,
      totalScheduledMinutes: day.totalScheduledMinutes,
      blocks: day.blocks,
    })),
    blocks: timeline.blocks,
  };
}
