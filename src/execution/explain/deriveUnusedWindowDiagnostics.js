/**
 * Diagnose large unexplained gaps in the final timeline.
 *
 * For each interior gap above the report threshold, explains whether the gap is
 * intentional recovery, capacity exhaustion, lack of demand, or avoidable unused
 * capacity — including candidate tasks and hard vs soft rejections.
 *
 * @module explain/deriveUnusedWindowDiagnostics
 */

import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { computeDailyCapacityModel } from '../scheduling/dailyCapacity.js';
import { resolveTaskEnergy } from '../scheduling/heuristics.js';
import { chooseSession } from '../scheduling/sessions/planDaySessions.js';
import { scoreSlotQuality, scoreTaskEnergyFit } from '../scheduling/slotQuality.js';
import { carveFreeWindows, horizonDateKeys } from '../scheduling/utils.js';
import { formatDayName } from '../optimization/plannerHeuristics.js';

/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */

/**
 * @typedef {'UNUSED_CAPACITY' | 'INTENTIONAL_RECOVERY' | 'NO_DEMAND' | 'CAPACITY_EXHAUSTED' | 'TRAILING_IDLE'} UnusedWindowStatus
 */

/**
 * @typedef {Object} UnusedWindowCandidate
 * @property {string} taskId
 * @property {string} title
 * @property {number} durationMinutes
 * @property {boolean} feasible
 * @property {'HARD' | 'SOFT' | 'RECOVERY' | undefined} rejectionType
 * @property {string} reason
 */

/**
 * @typedef {Object} UnusedWindowDiagnostic
 * @property {string} dateKey
 * @property {number} startMinutes
 * @property {number} endMinutes
 * @property {number} minutes
 * @property {string} startLabel
 * @property {string} endLabel
 * @property {string} dayLabel
 * @property {UnusedWindowStatus} status
 * @property {boolean} intentional
 * @property {string} reason
 * @property {UnusedWindowCandidate[]} candidateTasks
 * @property {boolean} anyFeasible
 */

/**
 * @param {number} minutes
 * @returns {string}
 */
function formatClock(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * @returns {Set<string>}
 */
function blockingTypes() {
  return new Set([
    ExecutionBlockType.COMMITMENT,
    ExecutionBlockType.TASK,
    ExecutionBlockType.BREAK,
    ExecutionBlockType.BUFFER,
    ExecutionBlockType.LUNCH,
  ]);
}

/**
 * @param {ExecutionContext} context
 * @param {ExecutionTimeline} timeline
 * @param {string} dateKey
 * @returns {{ dayStart: number, dayEnd: number, windows: import('../scheduling/utils.js').FreeWindow[] }}
 */
function dayGeometry(context, timeline, dateKey) {
  const { workingHours } = context.constraints;
  const planningStart = context.planningStart ?? {
    dateKey: context.currentDate,
    minutes: context.currentTimeMinutes,
  };

  const execWindow = context.executionWindowsByDay?.get(dateKey);
  let dayStart = execWindow?.executionStarts ?? workingHours.startMinutes;
  let dayEnd = execWindow?.windDownStart ?? workingHours.endMinutes;

  if (dateKey === planningStart.dateKey) {
    dayStart = Math.max(dayStart, planningStart.minutes);
  }

  if (dayEnd <= dayStart) {
    return { dayStart, dayEnd, windows: [] };
  }

  const occupied = timeline.blocks.filter((b) =>
    b.dateKey === dateKey && blockingTypes().has(b.type)
  );

  const windows = carveFreeWindows(dateKey, occupied, dayStart, dayEnd);
  return { dayStart, dayEnd, windows };
}

/**
 * Split unused stretches into interior vs trailing/leading idle.
 *
 * @param {Array<{ startMinutes: number, endMinutes: number }>} windows
 * @param {number} firstWorkStart
 * @param {number} lastWorkEnd
 */
function classifyIdle(windows, firstWorkStart, lastWorkEnd) {
  /** @type {Array<{ startMinutes: number, endMinutes: number, minutes: number }>} */
  const interior = [];
  let leadingMinutes = 0;
  let trailingMinutes = 0;

  for (const window of windows) {
    const minutes = window.endMinutes - window.startMinutes;
    if (minutes <= 0) continue;

    if (window.endMinutes <= firstWorkStart) {
      leadingMinutes += minutes;
    } else if (window.startMinutes >= lastWorkEnd) {
      trailingMinutes += minutes;
    } else {
      interior.push({ ...window, minutes });
    }
  }

  return { interior, leadingMinutes, trailingMinutes };
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {string} dateKey
 * @returns {{ plannedMinutes: number, plannedDeepMinutes: number, plannedAdminMinutes: number }}
 */
function plannedLoad(timeline, dateKey) {
  const tasks = timeline.blocks.filter(
    (b) => b.dateKey === dateKey && b.type === ExecutionBlockType.TASK
  );

  let plannedMinutes = 0;
  let plannedDeepMinutes = 0;
  let plannedAdminMinutes = 0;

  for (const block of tasks) {
    const minutes = block.endMinutes - block.startMinutes;
    plannedMinutes += minutes;
    if (block.sessionKind === 'deep') {
      plannedDeepMinutes += minutes;
    } else if (block.sessionKind === 'admin') {
      plannedAdminMinutes += minutes;
    } else {
      plannedDeepMinutes += Math.round(minutes * 0.6);
      plannedAdminMinutes += Math.round(minutes * 0.4);
    }
  }

  return { plannedMinutes, plannedDeepMinutes, plannedAdminMinutes };
}

/**
 * @param {Object} params
 * @param {ExecutionTask} params.task
 * @param {import('../scheduling/utils.js').FreeWindow} params.window
 * @param {ExecutionContext} params.context
 * @param {import('../models/DailyCapacityModel.ts').DailyCapacityModel} params.capacityModel
 * @param {ReturnType<typeof plannedLoad>} params.load
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} params.config
 * @returns {UnusedWindowCandidate}
 */
function evaluateTaskInWindow({
  task,
  window,
  context,
  capacityModel,
  load,
  config,
}) {
  const duration = task.estimatedMinutes;
  const energy = resolveTaskEnergy(task);
  const windowMinutes = window.endMinutes - window.startMinutes;

  if (!(duration > 0)) {
    return {
      taskId: task.id,
      title: task.title,
      durationMinutes: duration ?? 0,
      feasible: false,
      rejectionType: 'HARD',
      reason: 'Missing or zero duration',
    };
  }

  if (task.isBlocked) {
    return {
      taskId: task.id,
      title: task.title,
      durationMinutes: duration,
      feasible: false,
      rejectionType: 'HARD',
      reason: task.blockedReason || 'Blocked by dependencies',
    };
  }

  if (windowMinutes < duration) {
    return {
      taskId: task.id,
      title: task.title,
      durationMinutes: duration,
      feasible: false,
      rejectionType: 'HARD',
      reason: `Window too short (${windowMinutes} min < ${duration} min)`,
    };
  }

  const planningStart = context.planningStart ?? {
    dateKey: context.currentDate,
    minutes: context.currentTimeMinutes,
  };
  const startMinutes = Math.max(
    window.startMinutes,
    window.dateKey === planningStart.dateKey ? planningStart.minutes : window.startMinutes,
  );

  if (startMinutes + duration > window.endMinutes) {
    return {
      taskId: task.id,
      title: task.title,
      durationMinutes: duration,
      feasible: false,
      rejectionType: 'HARD',
      reason: 'Not enough time after planning start',
    };
  }

  if (duration > capacityModel.remainingCeilingMinutes) {
    return {
      taskId: task.id,
      title: task.title,
      durationMinutes: duration,
      feasible: false,
      rejectionType: 'HARD',
      reason: 'Daily workload ceiling reached',
    };
  }

  const slotOptions = {
    peakHourRanges: context.constraints.peakHourRanges ?? [],
    energyProfiles: context.preferences.energyProfiles ?? [],
    executionWindowProfiles: context.preferences.executionWindowProfiles ?? [],
    workingHoursEnd: context.constraints.workingHours.endMinutes,
    dateKey: window.dateKey,
  };

  const windowSpan = window.endMinutes - startMinutes;
  const gatingQuality = scoreSlotQuality(
    {
      startMinutes,
      endMinutes: startMinutes + Math.min(windowSpan, duration),
      dateKey: window.dateKey,
    },
    slotOptions,
  );

  const segment = {
    task,
    duration,
    segmentIndex: 0,
    segmentTotal: 1,
    energy,
    priorityScore: 0,
  };

  const choiceTarget = chooseSession({
    config,
    pool: [segment],
    availableMinutes: Math.min(windowSpan, capacityModel.remainingTargetMinutes),
    slotQuality: gatingQuality,
    relaxEnergy: false,
    remainingDeepCapacity: capacityModel.remainingDeepCapacityMinutes,
    remainingAdminCapacity: capacityModel.remainingAdminCapacityMinutes,
  });

  const choiceCeiling = chooseSession({
    config,
    pool: [segment],
    availableMinutes: windowSpan,
    slotQuality: gatingQuality,
    relaxEnergy: false,
    skipKindBudgets: true,
    remainingDeepCapacity: capacityModel.remainingDeepCapacityMinutes,
    remainingAdminCapacity: capacityModel.remainingAdminCapacityMinutes,
  });

  const choiceRelaxed = chooseSession({
    config,
    pool: [segment],
    availableMinutes: windowSpan,
    slotQuality: gatingQuality,
    relaxEnergy: true,
    skipKindBudgets: true,
    remainingDeepCapacity: capacityModel.remainingDeepCapacityMinutes,
    remainingAdminCapacity: capacityModel.remainingAdminCapacityMinutes,
  });

  const fitsTarget = choiceTarget?.fill.segments.some((s) => s.task.id === task.id);
  const fitsCeiling = choiceCeiling?.fill.segments.some((s) => s.task.id === task.id);
  const fitsRelaxed = choiceRelaxed?.fill.segments.some((s) => s.task.id === task.id);
  const energyFit = scoreTaskEnergyFit(energy, gatingQuality);

  if (fitsTarget || fitsCeiling || fitsRelaxed) {
    return {
      taskId: task.id,
      title: task.title,
      durationMinutes: duration,
      feasible: true,
      reason: fitsTarget
        ? 'Feasible in target round'
        : fitsCeiling
          ? 'Feasible in ceiling round'
          : 'Feasible in relaxed ceiling round',
    };
  }

  if (duration <= capacityModel.remainingTargetMinutes && energyFit < 40) {
    return {
      taskId: task.id,
      title: task.title,
      durationMinutes: duration,
      feasible: false,
      rejectionType: 'SOFT',
      reason: `Energy fit low (${Math.round(energyFit)}/100) without relaxed placement`,
    };
  }

  if (duration > capacityModel.remainingTargetMinutes && duration <= capacityModel.remainingCeilingMinutes) {
    return {
      taskId: task.id,
      title: task.title,
      durationMinutes: duration,
      feasible: false,
      rejectionType: 'SOFT',
      reason: 'Target budget exhausted — ceiling round should have considered this',
    };
  }

  if (duration <= capacityModel.remainingDeepCapacityMinutes || duration <= capacityModel.remainingAdminCapacityMinutes) {
    return {
      taskId: task.id,
      title: task.title,
      durationMinutes: duration,
      feasible: false,
      rejectionType: 'RECOVERY',
      reason: 'Session geometry or sub-budget blocked placement despite remaining ceiling',
    };
  }

  return {
    taskId: task.id,
    title: task.title,
    durationMinutes: duration,
    feasible: false,
    rejectionType: 'HARD',
    reason: 'No compatible session kind for this window',
  };
}

/**
 * @param {Object} params
 * @param {import('../scheduling/utils.js').FreeWindow & { minutes: number }} params.gap
 * @param {UnusedWindowCandidate[]} params.candidates
 * @param {import('../models/DailyCapacityModel.ts').DailyCapacityModel} params.capacityModel
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} params.config
 * @param {'interior' | 'trailing' | 'leading'} params.position
 * @returns {{ status: UnusedWindowStatus, intentional: boolean, reason: string }}
 */
function classifyGap({
  gap,
  candidates,
  capacityModel,
  config,
  position,
}) {
  const feasible = candidates.filter((candidate) => candidate.feasible);
  const longRecoveryMax = config.recovery.long.maxMinutes;

  if (position === 'trailing') {
    return {
      status: 'TRAILING_IDLE',
      intentional: true,
      reason: feasible.length > 0
        ? 'End-of-day slack — work could still fit before wind-down'
        : 'End-of-day slack after planned work finished',
    };
  }

  if (feasible.length > 0) {
    return {
      status: 'UNUSED_CAPACITY',
      intentional: false,
      reason: `${feasible.length} task(s) could fit this window`,
    };
  }

  if (candidates.length === 0) {
    if (gap.minutes <= longRecoveryMax) {
      return {
        status: 'INTENTIONAL_RECOVERY',
        intentional: true,
        reason: 'No remaining tasks — gap within legitimate recovery range',
      };
    }
    return {
      status: 'NO_DEMAND',
      intentional: false,
      reason: 'No unscheduled tasks to fill this window',
    };
  }

  if (capacityModel.remainingCeilingMinutes < config.fill.minTaskMinutes) {
    return {
      status: 'CAPACITY_EXHAUSTED',
      intentional: false,
      reason: 'Daily workload ceiling reached',
    };
  }

  const softOnly = candidates.every((candidate) =>
    candidate.rejectionType === 'SOFT' || candidate.rejectionType === 'RECOVERY'
  );

  if (softOnly && gap.minutes <= longRecoveryMax) {
    return {
      status: 'INTENTIONAL_RECOVERY',
      intentional: true,
      reason: 'Tasks rejected by soft preferences; gap within recovery tolerance',
    };
  }

  if (softOnly) {
    return {
      status: 'UNUSED_CAPACITY',
      intentional: false,
      reason: 'Tasks rejected by soft preferences or sub-budgets despite viable geometry',
    };
  }

  return {
    status: 'NO_DEMAND',
    intentional: false,
    reason: 'No task could fit under hard constraints',
  };
}

/**
 * @param {Object} params
 * @param {ExecutionContext} params.context
 * @param {ExecutionTimeline} params.timeline
 * @param {ExecutionTask[]} [params.unscheduledTasks]
 * @param {number} [params.horizonDays=7]
 * @returns {UnusedWindowDiagnostic[]}
 */
export function deriveUnusedWindowDiagnostics({
  context,
  timeline,
  unscheduledTasks = [],
  horizonDays = 7,
}) {
  const config = resolveSchedulingConfig(context.schedulingConfig);
  const reportThreshold = config.day.unusedWindowReportMinutes ?? 30;
  const dateKeys = horizonDateKeys(context.planFromDate, horizonDays);

  /** @type {UnusedWindowDiagnostic[]} */
  const diagnostics = [];

  const candidatePool = unscheduledTasks.filter((task) =>
    task.status !== 'completed' && (task.estimatedMinutes ?? 0) > 0 && !task.isBlocked
  );

  for (const dateKey of dateKeys) {
    const planningStart = context.planningStart ?? {
      dateKey: context.currentDate,
      minutes: context.currentTimeMinutes,
    };
    if (dateKey < planningStart.dateKey) continue;

    const { dayStart, dayEnd, windows } = dayGeometry(context, timeline, dateKey);
    if (windows.length === 0) continue;

    const taskBlocks = timeline.blocks.filter(
      (b) => b.dateKey === dateKey && b.type === ExecutionBlockType.TASK
    );
    const firstWorkStart = taskBlocks.length > 0
      ? Math.max(dayStart, Math.min(...taskBlocks.map((b) => b.startMinutes)))
      : dayEnd;
    const lastWorkEnd = taskBlocks.length > 0
      ? Math.min(dayEnd, Math.max(...taskBlocks.map((b) => b.endMinutes)))
      : dayStart;

    const idle = classifyIdle(windows, firstWorkStart, lastWorkEnd);

    const commitmentMinutes = timeline.blocks
      .filter((b) => b.dateKey === dateKey && b.type === ExecutionBlockType.COMMITMENT)
      .reduce((sum, b) => sum + (b.endMinutes - b.startMinutes), 0);

    const availableMinutes = windows.reduce(
      (sum, window) => sum + (window.endMinutes - window.startMinutes),
      0,
    );

    const load = plannedLoad(timeline, dateKey);
    const capacityModel = computeDailyCapacityModel({
      dateKey,
      availableMinutes,
      commitmentMinutes,
      plannedMinutes: load.plannedMinutes,
      plannedDeepMinutes: load.plannedDeepMinutes,
      plannedAdminMinutes: load.plannedAdminMinutes,
      peakHourRanges: context.constraints.peakHourRanges ?? [],
      config,
    });

    /** @type {Array<{ gap: import('../scheduling/utils.js').FreeWindow & { minutes: number }, position: 'interior' | 'trailing' | 'leading' }>} */
    const gaps = [
      ...idle.interior.map((gap) => ({ gap, position: /** @type {const} */ ('interior') })),
    ];

    if (idle.trailingMinutes >= reportThreshold) {
      gaps.push({
        gap: {
          dateKey,
          startMinutes: lastWorkEnd,
          endMinutes: dayEnd,
          minutes: idle.trailingMinutes,
        },
        position: 'trailing',
      });
    }

    for (const { gap, position } of gaps) {
      if (gap.minutes < reportThreshold) continue;

      const window = {
        dateKey,
        startMinutes: gap.startMinutes,
        endMinutes: gap.endMinutes,
      };

      const candidateTasks = candidatePool.map((task) =>
        evaluateTaskInWindow({
          task,
          window,
          context,
          capacityModel,
          load,
          config,
        })
      );

      const { status, intentional, reason } = classifyGap({
        gap,
        candidates: candidateTasks,
        capacityModel,
        config,
        position,
      });

      diagnostics.push({
        dateKey,
        startMinutes: gap.startMinutes,
        endMinutes: gap.endMinutes,
        minutes: gap.minutes,
        startLabel: formatClock(gap.startMinutes),
        endLabel: formatClock(gap.endMinutes),
        dayLabel: `${formatDayName(dateKey)} ${formatClock(gap.startMinutes)}–${formatClock(gap.endMinutes)}`,
        status,
        intentional,
        reason,
        candidateTasks,
        anyFeasible: candidateTasks.some((candidate) => candidate.feasible),
      });
    }
  }

  return diagnostics.sort((a, b) => {
    const dateDiff = a.dateKey.localeCompare(b.dateKey);
    if (dateDiff !== 0) return dateDiff;
    return a.startMinutes - b.startMinutes;
  });
}
