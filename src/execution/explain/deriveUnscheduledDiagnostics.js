/**
 * Explain why a task was not scheduled — candidate windows, rejections, hard vs soft.
 *
 * Re-derives free geometry and capacity from the final timeline so diagnostics
 * match what the user sees, without relying on stale placement-time snapshots.
 *
 * @module explain/deriveUnscheduledDiagnostics
 */

import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { computeDailyCapacityModel } from '../scheduling/dailyCapacity.js';
import { resolveTaskEnergy } from '../scheduling/heuristics.js';
import { chooseSession } from '../scheduling/sessions/planDaySessions.js';
import { scoreSlotQuality, scoreTaskEnergyFit } from '../scheduling/slotQuality.js';
import { scoreSessionPlacement } from '../scheduling/sessions/scoreSessionPlacement.js';
import { carveFreeWindows, horizonDateKeys } from '../scheduling/utils.js';
import { formatDayName } from '../optimization/plannerHeuristics.js';

/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */
/** @typedef {import('../models/TaskScheduleExplanation.ts').TaskUnscheduledDebug} TaskUnscheduledDebug */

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
 * @param {ExecutionTimeline} timeline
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
 * @typedef {'HARD' | 'SOFT' | 'RECOVERY'} RejectionType
 */

/**
 * @param {Object} params
 * @param {ExecutionTask} params.task
 * @param {ExecutionContext} params.context
 * @param {ExecutionTimeline} params.timeline
 * @param {number} [params.horizonDays=7]
 * @returns {TaskUnscheduledDebug}
 */
export function deriveUnscheduledDiagnostics({
  task,
  context,
  timeline,
  horizonDays = 7,
}) {
  const config = resolveSchedulingConfig(context.schedulingConfig);
  const duration = task.estimatedMinutes;
  const energy = resolveTaskEnergy(task);
  const dateKeys = horizonDateKeys(context.planFromDate, horizonDays);

  /** @type {TaskUnscheduledDebug['candidates']} */
  const candidates = [];

  if (!(duration > 0)) {
    return {
      durationMinutes: duration ?? 0,
      energy,
      summary: 'Task needs a valid duration before scheduling.',
      candidates: [],
      bestFeasible: null,
      primaryReason: {
        type: 'HARD',
        code: 'needs_duration',
        message: 'Missing or zero duration.',
      },
    };
  }

  if (task.isBlocked) {
    return {
      durationMinutes: duration,
      energy,
      summary: task.blockedReason || 'Blocked by dependencies or project order.',
      candidates: [],
      bestFeasible: null,
      primaryReason: {
        type: 'HARD',
        code: 'blocked',
        message: task.blockedReason || 'Dependencies or project order not satisfied.',
      },
    };
  }

  const segment = {
    task,
    duration,
    segmentIndex: 0,
    segmentTotal: 1,
    energy,
    priorityScore: 0,
  };

  /** @type {TaskUnscheduledDebug['bestFeasible']} */
  let bestFeasible = null;

  for (const dateKey of dateKeys) {
    const planningStart = context.planningStart ?? {
      dateKey: context.currentDate,
      minutes: context.currentTimeMinutes,
    };
    if (dateKey < planningStart.dateKey) continue;

    const { dayStart, dayEnd, windows } = dayGeometry(context, timeline, dateKey);
    if (windows.length === 0) {
      candidates.push({
        dateKey,
        windowStartMinutes: dayStart,
        windowEndMinutes: dayEnd,
        windowStartLabel: formatClock(dayStart),
        windowEndLabel: formatClock(dayEnd),
        windowMinutes: Math.max(0, dayEnd - dayStart),
        feasible: false,
        rejectionType: 'HARD',
        reason: dateKey === planningStart.dateKey && dayEnd <= dayStart
          ? 'No remaining working time today'
          : 'No free windows on this day',
        checks: [],
      });
      continue;
    }

    const commitmentMinutes = timeline.blocks
      .filter((b) => b.dateKey === dateKey && b.type === ExecutionBlockType.COMMITMENT)
      .reduce((sum, b) => sum + (b.endMinutes - b.startMinutes), 0);

    const availableMinutes = windows.reduce(
      (sum, w) => sum + (w.endMinutes - w.startMinutes),
      0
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

    const slotOptions = {
      peakHourRanges: context.constraints.peakHourRanges ?? [],
      energyProfiles: context.preferences.energyProfiles ?? [],
      executionWindowProfiles: context.preferences.executionWindowProfiles ?? [],
      workingHoursEnd: context.constraints.workingHours.endMinutes,
      dateKey,
    };

    for (const window of windows) {
      const windowMinutes = window.endMinutes - window.startMinutes;
      const label = `${formatDayName(dateKey)} ${formatClock(window.startMinutes)}–${formatClock(window.endMinutes)}`;

      /** @type {TaskUnscheduledDebug['candidates'][0]['checks']} */
      const checks = [];

      if (windowMinutes < duration) {
        candidates.push({
          dateKey,
          windowStartMinutes: window.startMinutes,
          windowEndMinutes: window.endMinutes,
          windowStartLabel: formatClock(window.startMinutes),
          windowEndLabel: formatClock(window.endMinutes),
          windowMinutes,
          feasible: false,
          rejectionType: 'HARD',
          reason: `Window too short (${windowMinutes} min < ${duration} min required)`,
          checks: [{ label: 'Sufficient duration', passed: false }],
        });
        continue;
      }

      checks.push({ label: 'Sufficient duration', passed: true });
      checks.push({ label: 'Dependency satisfied', passed: !task.isBlocked });

      const startMinutes = Math.max(window.startMinutes, dateKey === planningStart.dateKey
        ? planningStart.minutes
        : window.startMinutes);

      if (startMinutes + duration > window.endMinutes) {
        candidates.push({
          dateKey,
          windowStartMinutes: window.startMinutes,
          windowEndMinutes: window.endMinutes,
          windowStartLabel: formatClock(window.startMinutes),
          windowEndLabel: formatClock(window.endMinutes),
          windowMinutes,
          feasible: false,
          rejectionType: 'HARD',
          reason: 'Not enough time after current planning start',
          checks: [...checks, { label: 'After planning start', passed: false }],
        });
        continue;
      }

      checks.push({ label: 'After planning start', passed: true });

      const targetBudgetOk = duration <= capacityModel.remainingTargetMinutes;
      const ceilingBudgetOk = duration <= capacityModel.remainingCeilingMinutes;

      checks.push({
        label: 'Within daily target budget',
        passed: targetBudgetOk,
        detail: `${capacityModel.remainingTargetMinutes} min remaining of ${capacityModel.targetWorkloadMinutes} min target`,
      });
      checks.push({
        label: 'Within daily ceiling budget',
        passed: ceilingBudgetOk,
        detail: `${capacityModel.remainingCeilingMinutes} min remaining of ${capacityModel.hardCeilingMinutes} min ceiling`,
      });

      if (!ceilingBudgetOk) {
        candidates.push({
          dateKey,
          windowStartMinutes: window.startMinutes,
          windowEndMinutes: window.endMinutes,
          windowStartLabel: formatClock(window.startMinutes),
          windowEndLabel: formatClock(window.endMinutes),
          windowMinutes,
          feasible: false,
          rejectionType: 'HARD',
          reason: 'Daily workload ceiling reached',
          checks,
        });
        continue;
      }

      const windowSpan = window.endMinutes - startMinutes;
      const gatingQuality = scoreSlotQuality(
        {
          startMinutes,
          endMinutes: startMinutes + Math.min(windowSpan, duration),
          dateKey,
        },
        slotOptions
      );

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
        skipKindBudgets: false,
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

      const fitsTarget = choiceTarget?.fill.segments.some((s) => s.task.id === task.id)
        && (choiceTarget.fill.minutes >= duration || choiceTarget.fill.minutes >= config.fill.minTaskMinutes);
      const fitsCeiling = choiceCeiling?.fill.segments.some((s) => s.task.id === task.id);
      const fitsRelaxed = choiceRelaxed?.fill.segments.some((s) => s.task.id === task.id);

      checks.push({
        label: 'Session geometry (target round)',
        passed: Boolean(fitsTarget),
      });
      checks.push({
        label: 'Session geometry (ceiling round)',
        passed: Boolean(fitsCeiling),
      });

      const energyFit = scoreTaskEnergyFit(energy, gatingQuality);
      checks.push({
        label: 'Energy acceptable',
        passed: energyFit >= 40 || fitsRelaxed,
        detail: `Energy fit ${Math.round(energyFit)}/100`,
      });

      if (fitsTarget || fitsCeiling || fitsRelaxed) {
        const useChoice = fitsTarget ? choiceTarget : (fitsCeiling ? choiceCeiling : choiceRelaxed);
        const placement = scoreSessionPlacement({
          window,
          startMinutes,
          sessionMinutes: useChoice.fill.minutes,
          slotQuality: gatingQuality,
          energyFit,
          config,
          poolMinutes: duration,
          remainingCapacity: capacityModel.remainingCeilingMinutes,
          dayPlannedMinutes: load.plannedMinutes,
          dayTargetMinutes: capacityModel.targetWorkloadMinutes,
        });

        const entry = {
          dateKey,
          windowStartMinutes: window.startMinutes,
          windowEndMinutes: window.endMinutes,
          windowStartLabel: formatClock(window.startMinutes),
          windowEndLabel: formatClock(window.endMinutes),
          windowMinutes,
          feasible: true,
          rejectionType: undefined,
          reason: fitsTarget
            ? 'Feasible in target round'
            : !targetBudgetOk
              ? 'Feasible in ceiling round (target budget exhausted)'
              : 'Feasible in relaxed ceiling round',
          checks,
          score: placement.total,
          sessionKind: useChoice.name,
        };

        candidates.push(entry);

        if (!bestFeasible || (entry.score ?? 0) > (bestFeasible.score ?? 0)) {
          bestFeasible = {
            ...entry,
            label,
          };
        }
        continue;
      }

      /** Determine primary rejection among soft budget / kind gates */
      let rejectionType = /** @type {RejectionType} */ ('HARD');
      let reason = 'No compatible session kind fits this window';

      if (!targetBudgetOk && ceilingBudgetOk) {
        rejectionType = 'RECOVERY';
        reason = 'Target budget exhausted — ceiling round may still fit';
      } else if (
        capacityModel.remainingDeepCapacityMinutes < duration
        && capacityModel.remainingDeepCapacityMinutes >= config.fill.minTaskMinutes
      ) {
        rejectionType = 'RECOVERY';
        reason = `Deep-work sub-budget low (${capacityModel.remainingDeepCapacityMinutes} min left)`;
      } else if (gatingQuality < (config.session.kinds.deep?.minSlotQuality ?? 50)) {
        rejectionType = 'SOFT';
        reason = `Lower slot quality (${Math.round(gatingQuality)}) for deep work`;
      } else if (energyFit < 40) {
        rejectionType = 'SOFT';
        reason = `Lower energy fit (${Math.round(energyFit)}/100)`;
      }

      candidates.push({
        dateKey,
        windowStartMinutes: window.startMinutes,
        windowEndMinutes: window.endMinutes,
        windowStartLabel: formatClock(window.startMinutes),
        windowEndLabel: formatClock(window.endMinutes),
        windowMinutes,
        feasible: false,
        rejectionType,
        reason,
        checks,
        penalty: rejectionType === 'SOFT' ? Math.round(100 - energyFit) : undefined,
      });
    }
  }

  const feasibleCount = candidates.filter((c) => c.feasible).length;
  const hardBlocks = candidates.filter((c) => !c.feasible && c.rejectionType === 'HARD');

  /** @type {TaskUnscheduledDebug['primaryReason']} */
  let primaryReason;

  if (feasibleCount > 0) {
    primaryReason = {
      type: 'SOFT',
      code: 'outcompeted',
      message: bestFeasible
        ? `Feasible windows exist (best: ${bestFeasible.label}) but the task was not selected — likely lower priority or pool ordering.`
        : 'Feasible windows exist but the task was not placed.',
    };
  } else if (hardBlocks.length > 0) {
    const top = hardBlocks[0];
    primaryReason = {
      type: 'HARD',
      code: top.reason?.includes('ceiling') ? 'daily_ceiling' : 'no_window',
      message: top.reason ?? 'No hard-feasible window in the planning horizon.',
    };
  } else {
    primaryReason = {
      type: 'RECOVERY',
      code: 'sustainability',
      message: 'Windows exist but sustainability or sub-budget limits prevented placement.',
    };
  }

  const summary = feasibleCount > 0
    ? `Unscheduled despite ${feasibleCount} feasible window(s). ${primaryReason.message}`
    : primaryReason.message;

  return {
    durationMinutes: duration,
    energy,
    summary,
    candidates,
    bestFeasible,
    primaryReason,
  };
}
