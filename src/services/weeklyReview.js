import {
  endOfWeek,
  format,
  isWithinInterval,
  parseISO,
  isValid,
  startOfWeek,
} from 'date-fns';
import { calculateMomentumScore } from './taskBehaviorEngine.js';
import { weeklyReviewNoticeKey } from './authSession';
import { entriesBetween, selectFocusSessions, sumFocusMinutes } from './focusSessionRecord.js';

/** @typedef {'available' | 'no_planned_tasks'} CompletionRateStatus */

/**
 * @typedef {Object} WeeklyReviewPeriod
 * @property {Date} weekStart
 * @property {Date} weekEnd
 * @property {string} weekStartKey
 * @property {string} weekEndKey
 */

/**
 * @typedef {Object} WeeklyReviewMetrics
 * @property {WeeklyReviewPeriod} period
 * @property {number} plannedTaskCount
 * @property {number} completedTaskCount
 * @property {number|null} completionRate
 * @property {CompletionRateStatus} completionRateStatus
 * @property {string[]} plannedTaskIds
 * @property {number} momentumScore
 * @property {'up'|'down'|'stable'} trend
 * @property {number} workloadFactor
 * @property {{ high: number, medium: number, low: number }} difficultyBias
 * @property {number} recommendedDailyFocusBlocks
 * @property {number} deepWorkMinutes
 * @property {number} weekSessionCount
 * @property {number|null} sessionSuccessRate
 * @property {boolean} weekEnded
 * @property {boolean} reviewWeekComplete
 */

/**
 * @param {unknown} value
 * @returns {Date | null}
 */
export function toReviewDate(value) {
  if (!value) return null;
  if (typeof value?.toDate === 'function') return value.toDate();
  const parsed = typeof value === 'string' ? parseISO(value) : new Date(value);
  return isValid(parsed) ? parsed : null;
}

/**
 * @param {Date} [anchor=new Date()]
 * @returns {WeeklyReviewPeriod}
 */
export function resolveWeeklyReviewPeriod(anchor = new Date()) {
  const weekStart = startOfWeek(anchor, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(anchor, { weekStartsOn: 1 });
  return {
    weekStart,
    weekEnd,
    weekStartKey: format(weekStart, 'yyyy-MM-dd'),
    weekEndKey: format(weekEnd, 'yyyy-MM-dd'),
  };
}

/**
 * @param {Date} date
 * @param {Date} weekStart
 * @param {Date} weekEnd
 */
export function isDateInReviewPeriod(date, weekStart, weekEnd) {
  if (!date) return false;
  return isWithinInterval(date, { start: weekStart, end: weekEnd });
}

/**
 * @param {string} dateKey
 * @param {Date} weekStart
 * @param {Date} weekEnd
 */
export function isDateKeyInReviewPeriod(dateKey, weekStart, weekEnd) {
  if (!dateKey) return false;
  const date = parseISO(`${dateKey}T12:00:00`);
  return isValid(date) && isWithinInterval(date, { start: weekStart, end: weekEnd });
}

/**
 * Completed and interrupted focus sessions for a review week, using the canonical
 * eligibility and dedupe rules. Breaks are never included.
 *
 * @param {Array<Record<string, unknown>>} sessions
 * @param {{ weekStartKey: string, weekEndKey: string }} period
 */
export function weekFocusSessions(sessions, { weekStartKey, weekEndKey }) {
  const selection = selectFocusSessions(sessions);
  return {
    completed: entriesBetween(selection.sessions, weekStartKey, weekEndKey),
    interrupted: entriesBetween(selection.interrupted, weekStartKey, weekEndKey),
  };
}

/**
 * @param {Record<string, unknown>} task
 */
export function isTaskCompletedForReview(task) {
  return Boolean(task?.completed) || task?.status === 'completed';
}

/**
 * @param {Record<string, unknown>|null|undefined} weeklyPlan
 * @returns {Array<Record<string, unknown>>}
 */
export function extractExecutionBlocksFromWeeklyPlan(weeklyPlan) {
  if (!weeklyPlan) return [];

  /** @type {Array<Record<string, unknown>>} */
  const blocks = [];

  if (Array.isArray(weeklyPlan.generatedBlocks)) {
    blocks.push(...weeklyPlan.generatedBlocks);
  }

  for (const dateKey of weeklyPlan.dateKeys ?? []) {
    const day = weeklyPlan.days?.[dateKey];
    if (Array.isArray(day?.generatedBlocks)) {
      blocks.push(...day.generatedBlocks);
    }
  }

  return blocks;
}

/**
 * Collect unique planned task IDs for the review week.
 * Execution blocks dedupe by taskId — split/rescheduled blocks count once.
 *
 * @param {{
 *   tasks?: Array<Record<string, unknown>>,
 *   executionBlocks?: Array<Record<string, unknown>>,
 *   weekStart: Date,
 *   weekEnd: Date,
 * }} params
 * @returns {Set<string>}
 */
export function collectPlannedTaskIdsForWeek({
  tasks = [],
  executionBlocks = [],
  weekStart,
  weekEnd,
}) {
  /** @type {Set<string>} */
  const planned = new Set();

  for (const block of executionBlocks) {
    const taskId = block.taskId;
    if (!taskId) continue;
    const blockType = String(block.type ?? block.sourceType ?? '').toUpperCase();
    if (blockType && blockType !== 'TASK' && blockType !== 'SCHEDULED') continue;

    const dateKey = block.dateKey;
    if (dateKey && isDateKeyInReviewPeriod(String(dateKey), weekStart, weekEnd)) {
      planned.add(String(taskId));
    }
  }

  for (const task of tasks) {
    const taskId = task.id;
    if (!taskId) continue;

    const scheduledStart = toReviewDate(task.scheduledStart ?? task.scheduled_start);
    const scheduledEnd = toReviewDate(task.scheduledEnd ?? task.scheduled_end);
    const completedAt = toReviewDate(task.completedAt ?? task.completed_at);

    if (
      isDateInReviewPeriod(scheduledStart, weekStart, weekEnd)
      || isDateInReviewPeriod(scheduledEnd, weekStart, weekEnd)
      || isDateInReviewPeriod(completedAt, weekStart, weekEnd)
    ) {
      planned.add(String(taskId));
    }
  }

  return planned;
}

/**
 * @param {Set<string>} plannedTaskIds
 * @param {Array<Record<string, unknown>>} tasks
 * @param {Date} weekStart
 * @param {Date} weekEnd
 */
export function countCompletedPlannedTasks(plannedTaskIds, tasks, weekStart, weekEnd) {
  const tasksById = new Map(tasks.map((task) => [String(task.id), task]));
  let count = 0;

  for (const taskId of plannedTaskIds) {
    const task = tasksById.get(taskId);
    if (!task || !isTaskCompletedForReview(task)) continue;

    const completedAt = toReviewDate(task.completedAt ?? task.completed_at);
    if (completedAt && isDateInReviewPeriod(completedAt, weekStart, weekEnd)) {
      count += 1;
      continue;
    }

    // Completed without timestamp but planned this week — still counts.
    if (!completedAt) {
      count += 1;
    }
  }

  return count;
}

/**
 * Canonical weekly review metrics — single source of truth for the review UI.
 *
 * @param {{
 *   tasks?: Array<Record<string, unknown>>,
 *   sessions?: Array<Record<string, unknown>>,
 *   executionBlocks?: Array<Record<string, unknown>>,
 *   weeklyPlan?: Record<string, unknown>|null,
 *   weekStart: Date,
 *   weekEnd: Date,
 *   previousMomentumScore?: number|null,
 *   now?: Date,
 * }} params
 * @returns {WeeklyReviewMetrics}
 */
export function computeWeeklyReviewMetrics({
  tasks = [],
  sessions = [],
  executionBlocks = [],
  weeklyPlan = null,
  weekStart,
  weekEnd,
  previousMomentumScore = null,
  now = new Date(),
}) {
  const period = {
    weekStart,
    weekEnd,
    weekStartKey: format(weekStart, 'yyyy-MM-dd'),
    weekEndKey: format(weekEnd, 'yyyy-MM-dd'),
  };

  const blocks = executionBlocks.length > 0
    ? executionBlocks
    : extractExecutionBlocksFromWeeklyPlan(weeklyPlan);

  const plannedTaskIds = collectPlannedTaskIdsForWeek({
    tasks,
    executionBlocks: blocks,
    weekStart,
    weekEnd,
  });

  const plannedTaskCount = plannedTaskIds.size;
  const completedTaskCount = countCompletedPlannedTasks(plannedTaskIds, tasks, weekStart, weekEnd);

  /** @type {number|null} */
  let completionRate = null;
  /** @type {CompletionRateStatus} */
  let completionRateStatus = 'no_planned_tasks';

  if (plannedTaskCount > 0) {
    completionRate = Math.round((completedTaskCount / plannedTaskCount) * 100);
    completionRateStatus = 'available';
  }

  const { completed: completedSessions, interrupted: interruptedSessions } = weekFocusSessions(sessions, period);
  const weekSessionCount = completedSessions.length + interruptedSessions.length;
  const sessionSuccessRate = weekSessionCount > 0
    ? Math.round((completedSessions.length / weekSessionCount) * 100)
    : null;

  const deepWorkMinutes = sumFocusMinutes(completedSessions);

  const weekTasks = tasks.filter((task) => plannedTaskIds.has(String(task.id)));
  const momentum = calculateMomentumScore({
    tasks: weekTasks,
    sessions: completedSessions.map((entry) => entry.record),
    deepWorkMinutes,
    previousScore: previousMomentumScore,
  });

  const completionFraction = completionRateStatus === 'available'
    ? (completionRate ?? 0) / 100
    : 0;

  const workloadFactor = completionRateStatus !== 'available'
    ? 1
    : completionFraction < 0.6
      ? 0.8
      : completionFraction < 0.8
        ? 0.9
        : 1;

  const difficultyBias = momentum.trend === 'down'
    ? { high: 0.8, medium: 0.95, low: 1.15 }
    : momentum.trend === 'up'
      ? { high: 1.1, medium: 1, low: 0.95 }
      : { high: 1, medium: 1, low: 1 };

  const recommendedDailyFocusBlocks = completionRateStatus !== 'available'
    ? 4
    : completionFraction < 0.6
      ? 3
      : completionFraction < 0.8
        ? 4
        : 5;

  const weekEnded = now > weekEnd;

  return {
    period,
    plannedTaskCount,
    completedTaskCount,
    completionRate,
    completionRateStatus,
    plannedTaskIds: [...plannedTaskIds],
    momentumScore: momentum.momentum_score,
    trend: momentum.trend,
    workloadFactor,
    difficultyBias,
    recommendedDailyFocusBlocks,
    deepWorkMinutes: momentum.deep_work_minutes,
    weekSessionCount,
    sessionSuccessRate,
    weekEnded,
    reviewWeekComplete: weekEnded,
  };
}

/**
 * @param {WeeklyReviewMetrics} metrics
 */
export function formatCompletionRateLabel(metrics) {
  if (metrics.completionRateStatus === 'no_planned_tasks' || metrics.completionRate == null) {
    return 'N/A';
  }
  return `${metrics.completionRate}%`;
}

/**
 * @param {WeeklyReviewMetrics} metrics
 */
export function buildCompletionRateInsightText(metrics) {
  if (metrics.completionRateStatus === 'no_planned_tasks') {
    return 'No planned tasks this week, so completion rate isn\'t meaningful yet.';
  }

  const rate = metrics.completionRate ?? 0;
  const { plannedTaskCount, completedTaskCount } = metrics;

  if (rate >= 80) {
    return `You completed ${completedTaskCount} out of ${plannedTaskCount} planned tasks this week (${rate}% completion rate).`;
  }

  if (rate < 50) {
    return `Completion rate was ${rate}% — consider reducing planned tasks or adjusting expectations.`;
  }

  return `You completed ${completedTaskCount} out of ${plannedTaskCount} planned tasks this week (${rate}% completion rate).`;
}

/**
 * @param {Array<Record<string, unknown>>} reviews
 * @param {Date} weekStart
 * @param {Date} weekEnd
 * @returns {Record<string, unknown> | null}
 */
export function selectCurrentWeekReview(reviews, weekStart, weekEnd) {
  if (!Array.isArray(reviews) || reviews.length === 0) return null;

  const sorted = [...reviews].sort((a, b) => {
    const aDate = toReviewDate(a.createdAt)?.getTime() ?? 0;
    const bDate = toReviewDate(b.createdAt)?.getTime() ?? 0;
    return bDate - aDate;
  });

  for (const review of sorted) {
    const reviewWeekStart = toReviewDate(review.weekStart);
    if (reviewWeekStart && isWithinInterval(reviewWeekStart, { start: weekStart, end: weekEnd })) {
      return review;
    }
  }

  return null;
}

/**
 * @param {{
 *   metrics: WeeklyReviewMetrics,
 *   projects?: Array<Record<string, unknown>>,
 *   tasks?: Array<Record<string, unknown>>,
 *   weekStart: Date,
 *   weekEnd: Date,
 *   icons?: Record<string, unknown>,
 * }} params
 */
export function buildWeeklyReviewInsights({
  metrics,
  projects = [],
  tasks = [],
  weekStart,
  weekEnd,
  icons = {},
}) {
  const {
    success: successIcon,
    warning: warningIcon,
    info: infoIcon,
    down: downIcon,
    lightbulb: lightbulbIcon,
    cancel: cancelIcon,
  } = icons;

  /** @type {Array<{ type: string, icon: unknown, text: string }>} */
  const insightsList = [];

  if (metrics.completionRateStatus === 'no_planned_tasks') {
    insightsList.push({
      type: 'info',
      icon: infoIcon,
      text: buildCompletionRateInsightText(metrics),
    });
  } else {
    const rate = metrics.completionRate ?? 0;
    if (rate >= 80) {
      insightsList.push({
        type: 'success',
        icon: successIcon,
        text: buildCompletionRateInsightText(metrics),
      });
    } else if (rate < 50) {
      insightsList.push({
        type: 'warning',
        icon: downIcon ?? warningIcon,
        text: buildCompletionRateInsightText(metrics),
      });
    } else {
      insightsList.push({
        type: 'info',
        icon: infoIcon,
        text: buildCompletionRateInsightText(metrics),
      });
    }
  }

  if (metrics.weekSessionCount > 0 && metrics.sessionSuccessRate != null) {
    if (metrics.sessionSuccessRate >= 80) {
      insightsList.push({
        type: 'success',
        icon: successIcon,
        text: `High focus session success rate: ${metrics.sessionSuccessRate}% of sessions completed`,
      });
    } else if (metrics.sessionSuccessRate < 50) {
      insightsList.push({
        type: 'warning',
        icon: downIcon ?? warningIcon,
        text: `Focus sessions struggled: only ${metrics.sessionSuccessRate}% were completed`,
      });
    }
  }

  const stalledProjects = projects.filter((project) => {
    if (!project.taskIds || project.taskIds.length === 0) return false;

    const projectTasks = tasks.filter((t) => project.taskIds.includes(t.id));
    const recentActivity = projectTasks.some((task) => {
      const updated = toReviewDate(task.updatedAt || task.createdAt);
      if (!updated) return false;
      return isDateInReviewPeriod(updated, weekStart, weekEnd);
    });

    return !recentActivity && projectTasks.some((t) => !isTaskCompletedForReview(t));
  });

  if (stalledProjects.length > 0) {
    insightsList.push({
      type: 'warning',
      icon: cancelIcon ?? warningIcon,
      text: `${stalledProjects.length} project(s) have stalled — no activity during this review week`,
    });
  }

  return insightsList.slice(0, 5);
}

/**
 * Extended insights builder with sessions for interruption insight.
 *
 * @param {{
 *   metrics: WeeklyReviewMetrics,
 *   projects?: Array<Record<string, unknown>>,
 *   tasks?: Array<Record<string, unknown>>,
 *   sessions?: Array<Record<string, unknown>>,
 *   weekStart: Date,
 *   weekEnd: Date,
 *   icons?: Record<string, unknown>,
 * }} params
 */
export function buildWeeklyReviewInsightList({
  metrics,
  projects = [],
  tasks = [],
  sessions = [],
  weekStart,
  weekEnd,
  icons = {},
}) {
  const base = buildWeeklyReviewInsights({
    metrics,
    projects,
    tasks,
    weekStart,
    weekEnd,
    icons,
  });

  const {
    success: successIcon,
    info: infoIcon,
    lightbulb: lightbulbIcon,
  } = icons;

  const { interrupted: interruptedSessions } = weekFocusSessions(sessions, {
    weekStartKey: format(weekStart, 'yyyy-MM-dd'),
    weekEndKey: format(weekEnd, 'yyyy-MM-dd'),
  });
  if (interruptedSessions.length > 0) {
    base.push({
      type: 'info',
      icon: lightbulbIcon ?? infoIcon,
      text: `${interruptedSessions.length} focus session(s) were interrupted — consider blocking distractions`,
    });
  }

  const plannedTasks = tasks.filter((task) => metrics.plannedTaskIds.includes(String(task.id)));
  const highEffortCompleted = plannedTasks.filter(
    (t) => isTaskCompletedForReview(t)
      && (t.estimatedEffort || t.effort_level) === 'high',
  ).length;

  if (highEffortCompleted > 0) {
    base.push({
      type: 'success',
      icon: successIcon,
      text: `You completed ${highEffortCompleted} high-effort planned task(s) this week — great work!`,
    });
  }

  return base.slice(0, 5);
}

/**
 * @param {WeeklyReviewMetrics} metrics
 */
export function metricsToWeeklyAdjustment(metrics) {
  return {
    completion_rate: metrics.completionRate,
    completion_rate_status: metrics.completionRateStatus,
    momentum_score: metrics.momentumScore,
    trend: metrics.trend,
    workload_factor: metrics.workloadFactor,
    difficulty_bias: metrics.difficultyBias,
    deep_work_minutes: metrics.deepWorkMinutes,
    recommended_daily_focus_blocks: metrics.recommendedDailyFocusBlocks,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * @param {{
 *   metrics: WeeklyReviewMetrics,
 *   reviewSaved: boolean,
 *   now?: Date,
 * }} params
 */
export function resolveWeeklyReviewNotification({ metrics, reviewSaved, now = new Date() }) {
  if (reviewSaved) {
    return {
      type: 'complete',
      title: 'Weekly review complete',
      message: 'Your strategic focus for this week is saved.',
    };
  }

  if (metrics.weekEnded) {
    return {
      type: 'due',
      title: 'Weekly review ready',
      message: 'Your week has ended — review your progress and set focus for next week.',
    };
  }

  if (metrics.plannedTaskCount > 0 && metrics.completionRateStatus === 'available') {
    return {
      type: 'in_progress',
      title: 'Week in progress',
      message: `${formatCompletionRateLabel(metrics)} of planned tasks completed so far this week.`,
    };
  }

  return null;
}

/**
 * @param {string} weekStartKey
 */
export function isWeeklyReviewNoticeDismissed(weekStartKey) {
  if (typeof window === 'undefined') return false;
  const key = weeklyReviewNoticeKey(weekStartKey);
  if (!key) return false;
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/**
 * @param {string} weekStartKey
 */
export function dismissWeeklyReviewNotice(weekStartKey) {
  if (typeof window === 'undefined') return;
  const key = weeklyReviewNoticeKey(weekStartKey);
  if (!key) return;
  try {
    window.localStorage.setItem(key, '1');
  } catch {
    // ignore
  }
}
