/**
 * Pass 5 — Build work sessions and fill them with compatible tasks.
 *
 * Scheduling is driven by the Daily Capacity Model: each day has a target
 * workload, deep/admin budgets, and recovery requirements. The planner continues
 * opening sessions until the sustainable target is reached, then backfills
 * meaningful remaining capacity up to the hard ceiling — without stopping after
 * a single session and without overloading the day.
 *
 * @module scheduling/passes/buildWorkSessions
 */

import { resolveSchedulingConfig } from '../../config/schedulingConfig.js';
import { updateDailyCapacityLoad } from '../dailyCapacity.js';
import { isPeakAlignedPlacement } from '../slotQuality.js';
import { scoreDayPlacement } from '../heuristics.js';
import { horizonDateKeys } from '../utils.js';
import { createDayPlanState, planDaySessions } from '../sessions/planDaySessions.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */
/** @typedef {import('../../models/WorkSession.ts').WorkSession} WorkSession */
/** @typedef {import('../../models/DailyCapacityModel.ts').DailyCapacityModel} DailyCapacityModel */
/** @typedef {import('../heuristics.js').WorkSegment} WorkSegment */
/** @typedef {import('../utils.js').FreeWindow} FreeWindow */

/** @param {string} sessionKind */
function isDeepKind(sessionKind) {
  return sessionKind === 'deep';
}

/**
 * @param {ExecutionContext} context
 * @param {string} dateKey
 * @returns {boolean}
 */
function isPartialPlanningDay(context, dateKey) {
  const planningStart = context.planningStart;
  if (!planningStart || planningStart.dateKey !== dateKey) return false;

  const execWindow = context.executionWindowsByDay?.get(dateKey);
  const dayStart = execWindow?.executionStarts ?? context.constraints.workingHours.startMinutes;
  return planningStart.minutes > dayStart;
}

/**
 * @param {DailyCapacityModel} model
 * @param {'target'|'ceiling'} phase
 * @param {ExecutionContext} context
 * @param {string} dateKey
 * @returns {number}
 */
function resolveDayBudget(model, phase, context, dateKey) {
  if (phase === 'target' && isPartialPlanningDay(context, dateKey)) {
    return model.remainingCeilingMinutes;
  }

  return phase === 'target'
    ? model.remainingTargetMinutes
    : model.remainingCeilingMinutes;
}

/**
 * Schedule the active planning day before later days so remaining time today
 * is not skipped when a profile lowers the sustainable target.
 *
 * @param {string[]} dateKeys
 * @param {ExecutionContext} context
 * @returns {string[]}
 */
function dateKeysForScheduling(dateKeys, context) {
  const planningDate = context.planningStart?.dateKey;
  if (!planningDate || !dateKeys.includes(planningDate)) return dateKeys;

  return [planningDate, ...dateKeys.filter((dateKey) => dateKey !== planningDate)];
}

/**
 * @param {ExecutionContext} context
 * @param {{
 *   commitmentBlocks: ExecutionBlock[],
 *   freeWindowsByDay: Map<string, FreeWindow[]>,
 *   dailyCapacityByDay: Map<string, number>,
 *   dailyHardCeilingByDay?: Map<string, number>,
 *   dailyCapacityModelByDay?: Map<string, DailyCapacityModel>,
 *   workSegments: WorkSegment[],
 * }} state
 * @param {{ horizonDays?: number }} [options]
 */
export function buildWorkSessions(context, state, options = {}) {
  const horizonDays = options.horizonDays ?? 7;
  const dateKeys = horizonDateKeys(context.planFromDate, horizonDays);
  const config = resolveSchedulingConfig(context.schedulingConfig);

  /** Segments grouped per task, ordered so earlier parts are scheduled first. */
  /** @type {Map<string, WorkSegment[]>} */
  const segmentsByTask = new Map();
  for (const segment of state.workSegments) {
    const list = segmentsByTask.get(segment.task.id) ?? [];
    list.push(segment);
    segmentsByTask.set(segment.task.id, list);
  }
  for (const list of segmentsByTask.values()) {
    list.sort((a, b) => a.segmentIndex - b.segmentIndex);
  }

  /** @type {Map<string, number>} */
  const placedByTask = new Map();

  /**
   * @returns {WorkSegment[]}
   */
  function nextPool() {
    /** @type {WorkSegment[]} */
    const pool = [];

    for (const [taskId, segments] of segmentsByTask.entries()) {
      const placed = placedByTask.get(taskId) ?? 0;
      if (placed >= segments.length) continue;
      const segment = segments[placed];
      if (segment.task.status === 'completed') continue;
      pool.push(segment);
    }

    return pool.sort((a, b) => {
      const scoreDiff = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
      if (scoreDiff !== 0) return scoreDiff;
      return String(a.task.id).localeCompare(String(b.task.id));
    });
  }

  /** @param {WorkSegment} segment */
  function onPlaced(segment) {
    placedByTask.set(segment.task.id, (placedByTask.get(segment.task.id) ?? 0) + 1);
  }

  /** @type {Map<string, import('../sessions/planDaySessions.js').DayPlanState>} */
  const dayStates = new Map();
  /** @type {Map<string, DailyCapacityModel>} */
  const capacityModels = new Map();

  for (const dateKey of dateKeys) {
    if (context.planningStart && dateKey < context.planningStart.dateKey) {
      dayStates.set(dateKey, createDayPlanState([]));
      continue;
    }
    dayStates.set(dateKey, createDayPlanState(state.freeWindowsByDay.get(dateKey) ?? []));

    const baseModel = state.dailyCapacityModelByDay?.get(dateKey);
    if (baseModel) {
      capacityModels.set(dateKey, { ...baseModel });
    } else {
      capacityModels.set(dateKey, {
        dateKey,
        availableMinutes: state.dailyCapacityByDay.get(dateKey) ?? 0,
        effectiveAvailableMinutes: state.dailyCapacityByDay.get(dateKey) ?? 0,
        commitmentLoadMinutes: 0,
        commitmentLoadRatio: 0,
        deepWorkCapacityMinutes: 0,
        adminCapacityMinutes: state.dailyCapacityByDay.get(dateKey) ?? 0,
        recoveryRequirementMinutes: 0,
        targetWorkloadMinutes: state.dailyCapacityByDay.get(dateKey) ?? 0,
        hardCeilingMinutes: state.dailyHardCeilingByDay?.get(dateKey)
          ?? state.dailyCapacityByDay.get(dateKey) ?? 0,
        utilizationTarget: 0,
        currentTaskLoadMinutes: 0,
        currentDeepWorkMinutes: 0,
        currentAdminMinutes: 0,
        currentRecoveryMinutes: 0,
        cognitiveLoad: 0,
        remainingTargetMinutes: state.dailyCapacityByDay.get(dateKey) ?? 0,
        remainingCeilingMinutes: state.dailyHardCeilingByDay?.get(dateKey)
          ?? state.dailyCapacityByDay.get(dateKey) ?? 0,
        remainingDeepCapacityMinutes: 0,
        remainingAdminCapacityMinutes: state.dailyCapacityByDay.get(dateKey) ?? 0,
        remainingCapacity: state.dailyCapacityByDay.get(dateKey) ?? 0,
        executionProbability: 1,
        energyPreservationScore: 1,
        sustainableFocusCapacity: state.dailyCapacityByDay.get(dateKey) ?? 0,
        hardCeiling: state.dailyHardCeilingByDay?.get(dateKey)
          ?? state.dailyCapacityByDay.get(dateKey) ?? 0,
        effectiveAvailableTime: state.dailyCapacityByDay.get(dateKey) ?? 0,
        availableTime: state.dailyCapacityByDay.get(dateKey) ?? 0,
        commitmentMinutes: 0,
        plannedMinutes: 0,
      });
    }
  }

  /** @type {WorkSession[]} */
  const sessions = [];
  /** @type {ExecutionBlock[]} */
  const taskBlocks = [];
  /** @type {ExecutionBlock[]} */
  const recoveryBlocks = [];

  /**
   * @param {'target'|'ceiling'} phase
   * @param {{ relaxEnergy?: boolean, windowFillMode?: boolean, skipKindBudgets?: boolean }} roundOptions
   */
  function runRound(phase, { relaxEnergy = false, windowFillMode = false, skipKindBudgets = false } = {}) {
    for (const dateKey of dateKeysForScheduling(dateKeys, context)) {
      if (context.planningStart && dateKey < context.planningStart.dateKey) continue;
      if (nextPool().length === 0) return;

      const dayState = dayStates.get(dateKey);
      const model = capacityModels.get(dateKey);
      if (!dayState || !model || dayState.windows.length === 0) continue;

      const budget = resolveDayBudget(model, phase, context, dateKey);

      if (budget < config.fill.minTaskMinutes) continue;

      const result = planDaySessions({
        dateKey,
        dayState,
        commitmentBlocks: state.commitmentBlocks,
        config,
        context,
        capacityMinutes: budget,
        capacityModel: model,
        nextPool,
        onPlaced,
        relaxEnergy,
        windowFillMode: windowFillMode || phase === 'ceiling',
        skipKindBudgets: skipKindBudgets || phase === 'ceiling',
      });

      if (result.plannedMinutes <= 0) continue;

      sessions.push(...result.sessions);
      taskBlocks.push(...result.taskBlocks);
      recoveryBlocks.push(...result.recoveryBlocks);

      let deepAdded = 0;
      let adminAdded = 0;
      let recoveryAdded = 0;

      for (const session of result.sessions) {
        const minutes = session.endMinutes - session.startMinutes;
        if (isDeepKind(session.kind)) {
          deepAdded += minutes;
        } else if (session.kind === 'admin') {
          adminAdded += minutes;
        } else {
          deepAdded += minutes * 0.6;
          adminAdded += minutes * 0.4;
        }
      }

      for (const block of result.recoveryBlocks) {
        recoveryAdded += block.endMinutes - block.startMinutes;
      }

      capacityModels.set(
        dateKey,
        updateDailyCapacityLoad(model, {
          plannedMinutes: model.currentTaskLoadMinutes + result.plannedMinutes,
          plannedDeepMinutes: model.currentDeepWorkMinutes + Math.round(deepAdded),
          plannedAdminMinutes: model.currentAdminMinutes + Math.round(adminAdded),
          plannedRecoveryMinutes: model.currentRecoveryMinutes + recoveryAdded,
        })
      );
    }
  }

  /**
   * Final pass: fill the largest remaining windows first so viable interior
   * holes are not left behind because earlier days consumed the task pool.
   *
   * @param {number} gapThreshold
   */
  function runGapFillRound(gapThreshold) {
    const rankedDays = dateKeys
      .filter((dateKey) => !context.planningStart || dateKey >= context.planningStart.dateKey)
      .map((dateKey) => {
        const dayState = dayStates.get(dateKey);
        const largest = dayState?.windows.reduce(
          (max, window) => Math.max(max, window.endMinutes - window.startMinutes),
          0,
        ) ?? 0;
        return { dateKey, largest };
      })
      .filter(({ largest }) => largest >= gapThreshold)
      .sort((a, b) => b.largest - a.largest);

    for (const { dateKey } of rankedDays) {
      if (nextPool().length === 0) break;

      const dayState = dayStates.get(dateKey);
      const model = capacityModels.get(dateKey);
      if (!dayState || !model || dayState.windows.length === 0) continue;

      const budget = model.remainingCeilingMinutes;
      if (budget < config.fill.minTaskMinutes) continue;

      const result = planDaySessions({
        dateKey,
        dayState,
        commitmentBlocks: state.commitmentBlocks,
        config,
        context,
        capacityMinutes: budget,
        capacityModel: model,
        nextPool,
        onPlaced,
        relaxEnergy: true,
        windowFillMode: true,
        skipKindBudgets: true,
      });

      if (result.plannedMinutes <= 0) continue;

      sessions.push(...result.sessions);
      taskBlocks.push(...result.taskBlocks);
      recoveryBlocks.push(...result.recoveryBlocks);

      let deepAdded = 0;
      let adminAdded = 0;
      let recoveryAdded = 0;

      for (const session of result.sessions) {
        const minutes = session.endMinutes - session.startMinutes;
        if (isDeepKind(session.kind)) {
          deepAdded += minutes;
        } else if (session.kind === 'admin') {
          adminAdded += minutes;
        } else {
          deepAdded += minutes * 0.6;
          adminAdded += minutes * 0.4;
        }
      }

      for (const block of result.recoveryBlocks) {
        recoveryAdded += block.endMinutes - block.startMinutes;
      }

      capacityModels.set(
        dateKey,
        updateDailyCapacityLoad(model, {
          plannedMinutes: model.currentTaskLoadMinutes + result.plannedMinutes,
          plannedDeepMinutes: model.currentDeepWorkMinutes + Math.round(deepAdded),
          plannedAdminMinutes: model.currentAdminMinutes + Math.round(adminAdded),
          plannedRecoveryMinutes: model.currentRecoveryMinutes + recoveryAdded,
        })
      );
    }
  }

  const gapFillThreshold = config.day.interiorGapWarnMinutes
    ?? config.capacity.meaningfulRemainingMinutes
    ?? 45;

  // Round 1: fill toward sustainable target workload.
  runRound('target');
  // Round 2: backfill meaningful remaining capacity up to hard ceiling.
  runRound('ceiling', { windowFillMode: true, skipKindBudgets: true });
  if (config.fill.allowEnergyRelaxation) {
    runRound('ceiling', { relaxEnergy: true, windowFillMode: true, skipKindBudgets: true });
  }
  // Round 4: prioritise the largest remaining interior windows.
  runGapFillRound(gapFillThreshold);

  for (const dateKey of dateKeys) {
    const dayState = dayStates.get(dateKey);
    const model = capacityModels.get(dateKey);
    if (!dayState?.lunchBlock) continue;
    if ((model?.currentTaskLoadMinutes ?? 0) <= 0) continue;
    recoveryBlocks.push(dayState.lunchBlock);
  }

  sessions.sort((a, b) => {
    const dateDiff = a.dateKey.localeCompare(b.dateKey);
    if (dateDiff !== 0) return dateDiff;
    return a.startMinutes - b.startMinutes;
  });
  sessions.forEach((session, index) => {
    session.indexInDay = sessions
      .slice(0, index)
      .filter((s) => s.dateKey === session.dateKey).length;
  });

  const capacityOf = (dateKey) => capacityModels.get(dateKey)?.targetWorkloadMinutes ?? 0;
  const ceilingOf = (dateKey) => capacityModels.get(dateKey)?.hardCeilingMinutes ?? capacityOf(dateKey);

  const placements = buildPlacements({
    sessions,
    context,
    dateKeys,
    capacityModels,
    capacityOf,
    ceilingOf,
  });

  /** @type {ExecutionTask[]} */
  const unscheduledTasks = [];
  for (const [taskId, segments] of segmentsByTask.entries()) {
    if ((placedByTask.get(taskId) ?? 0) > 0) continue;
    unscheduledTasks.push(segments[0].task);
  }

  return {
    taskBlocks,
    recoveryBlocks,
    sessions,
    unscheduledTasks,
    placements,
    dailyCapacityModelByDay: capacityModels,
    state: {
      taskBlocks,
      recoveryBlocks,
      sessions,
      unscheduledTasks,
      placements,
      dailyCapacityModelByDay: capacityModels,
    },
  };
}

/**
 * @param {Object} params
 * @param {WorkSession[]} params.sessions
 * @param {ExecutionContext} params.context
 * @param {string[]} params.dateKeys
 * @param {Map<string, DailyCapacityModel>} params.capacityModels
 * @param {(dateKey: string) => number} params.capacityOf
 * @param {(dateKey: string) => number} params.ceilingOf
 */
function buildPlacements({
  sessions,
  context,
  dateKeys,
  capacityModels,
  capacityOf,
  ceilingOf,
}) {
  /** @type {import('../../explain/placementFactors.js').PlacementRecord[]} */
  const placements = [];

  for (const session of sessions) {
    session.tasks.forEach((allocation, position) => {
      const previous = position > 0 ? session.tasks[position - 1] : null;
      const model = capacityModels.get(session.dateKey);

      placements.push({
        blockId: allocation.blockId,
        taskId: allocation.taskId,
        dateKey: session.dateKey,
        startMinutes: allocation.startMinutes,
        endMinutes: allocation.endMinutes,
        duration: allocation.endMinutes - allocation.startMinutes,
        windowMinutes: session.window.endMinutes - session.window.startMinutes,
        windowStartMinutes: session.window.startMinutes,
        windowEndMinutes: session.window.endMinutes,
        segmentIndex: allocation.segmentIndex,
        segmentTotal: allocation.segmentTotal,
        energy: allocation.energy,
        forcedToday: false,
        energyAlternation: Boolean(previous && previous.energy !== allocation.energy),
        projectMix: Boolean(previous && previous.projectId !== allocation.projectId),
        slotQuality: session.slotQuality,
        peakAligned: isPeakAlignedPlacement(allocation.energy, session.slotQuality),
        sessionId: session.id,
        sessionKind: session.kind,
        sessionLabel: session.label,
        positionInSession: position + 1,
        sessionTaskCount: session.tasks.length,
        dayCapacityMinutes: model?.targetWorkloadMinutes,
        dayPlannedMinutes: model?.currentTaskLoadMinutes,
        dayScore: scoreDayPlacement({
          dateKey: session.dateKey,
          currentDate: context.currentDate,
          planningStartDate: context.planningStart?.dateKey ?? context.currentDate,
          plannedMinutes: model?.currentTaskLoadMinutes ?? 0,
          capacityMinutes: capacityOf(session.dateKey),
          hardCeilingMinutes: ceilingOf(session.dateKey),
          projectsOnDay: new Set(),
          segmentProjectId: allocation.projectId,
          lastEnergy: previous?.energy ?? null,
          segmentEnergy: allocation.energy,
          dayIndex: dateKeys.indexOf(session.dateKey),
        }),
      });
    });
  }

  return placements;
}
