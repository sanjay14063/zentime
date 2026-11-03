/**
 * Plan one day as a sequence of work sessions.
 *
 * The planner repeats:
 *
 *   create session → fill with compatible tasks → insert recovery → next session
 *
 * Each session picks the best start across *all* of the day's remaining free
 * space rather than draining windows front to back, so a demanding session can
 * claim a peak hour while lighter work settles into whatever is left. Placing a
 * session splits the window it landed in, and those fragments are what later
 * sessions choose from.
 *
 * Session and recovery lengths come from `config/schedulingConfig.js` — nothing
 * here is hardcoded.
 *
 * @module scheduling/sessions/planDaySessions
 */

import { ExecutionBlockType } from '../../models/ExecutionBlock.ts';
import {
  earnsRecoveryBreak,
  estimateFollowingUrgency,
  resolveAdaptiveRecovery,
  resolveSeparationMinutes,
  resolveShortTransitionMinutes,
  shouldEmitRecoveryBlock,
} from '../../config/resolveAdaptiveRecovery.js';
import { parsePeakRanges, scoreSlotQuality, scoreTaskEnergyFit } from '../slotQuality.js';
import { CLOCK_GRANULARITY_MINUTES, blockId, ceilToClockGrid } from '../utils.js';
import { fillSession, sessionEnergy } from './fillSession.js';
import { reserveLunch } from './reserveLunch.js';
import {
  enumerateSessionStarts,
  scoreSessionPlacement,
} from './scoreSessionPlacement.js';

/** @typedef {import('../heuristics.js').WorkSegment} WorkSegment */
/** @typedef {import('../../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../../models/WorkSession.ts').WorkSession} WorkSession */
/** @typedef {import('../../models/SchedulingConfig.ts').SchedulingConfig} SchedulingConfig */
/** @typedef {import('../../models/SchedulingConfig.ts').SessionKindConfig} SessionKindConfig */
/** @typedef {import('../utils.js').FreeWindow} FreeWindow */

/**
 * Mutable per-day state carried between planning rounds.
 *
 * @typedef {Object} DayPlanState
 * @property {FreeWindow[]} windows Free space still available
 * @property {number} accumulatedFocusMinutes Work booked today in total
 * @property {number} focusSinceRecovery Work since the last medium/long recovery
 * @property {number} focusSinceBreak Work since the last booked recovery block of any kind
 * @property {number} deepSessionsSinceRecovery Deep bouts since the last long break
 * @property {number} sessionCount Sessions already opened today
 * @property {boolean} lunchReserved Whether a midday break was already carved out
 * @property {ExecutionBlock|null} lunchBlock Pending lunch break, if reserved
 * @property {number|null} lastBlockedUntil End of the last session footprint
 */

/**
 * @param {FreeWindow[]} windows
 * @returns {DayPlanState}
 */
export function createDayPlanState(windows) {
  return {
    windows: windows.map((w) => ({ ...w })),
    accumulatedFocusMinutes: 0,
    focusSinceRecovery: 0,
    focusSinceBreak: 0,
    deepSessionsSinceRecovery: 0,
    sessionCount: 0,
    lunchReserved: false,
    lunchBlock: null,
    lastBlockedUntil: null,
  };
}

/**
 * Pick the best session kind for the room available.
 *
 * Kinds are tried in configured order (deep first) and the first one that can be
 * filled to its own minimum wins. When nothing reaches its minimum, the largest
 * partial fill is used so leftover time still does useful work — this is what
 * lets small admin tasks mop up short windows.
 *
 * @param {Object} params
 * @param {SchedulingConfig} params.config
 * @param {WorkSegment[]} params.pool
 * @param {number} params.availableMinutes
 * @param {number} params.slotQuality
 * @param {boolean} params.relaxEnergy
 * @param {number} [params.remainingDeepCapacity]
 * @param {number} [params.remainingAdminCapacity]
 * @returns {{ name: string, kind: SessionKindConfig, fill: import('./fillSession.js').FillResult }|null}
 */
export function chooseSession({
  config,
  pool,
  availableMinutes,
  slotQuality,
  relaxEnergy,
  skipKindBudgets = false,
  remainingDeepCapacity,
  remainingAdminCapacity,
}) {
  const { minTaskMinutes, batchSameProject } = config.fill;
  const focusedMin = config.session.kinds.focused?.minMinutes ?? 40;

  // Small windows should open admin first; large ones still prefer deep when it fits.
  const kindOrder = availableMinutes < focusedMin
    ? [...config.session.order].reverse()
    : config.session.order;

  /** @type {Array<{ name: string, kind: SessionKindConfig, fill: import('./fillSession.js').FillResult, slack: number, utilization: number }>} */
  const options = [];

  for (const name of kindOrder) {
    const kind = config.session.kinds[name];
    if (!kind) continue;
    if (availableMinutes < kind.minMinutes) continue;
    if (slotQuality < kind.minSlotQuality) continue;

    if (name === 'deep' && !skipKindBudgets && remainingDeepCapacity != null && remainingDeepCapacity < kind.minMinutes) {
      continue;
    }
    if (name === 'admin' && !skipKindBudgets && remainingAdminCapacity != null && remainingAdminCapacity < kind.minMinutes) {
      continue;
    }

    const fill = fillSession({
      pool,
      kind,
      kindName: name,
      availableMinutes,
      minTaskMinutes,
      batchSameProject,
      relaxEnergy,
    });

    if (fill.minutes < minTaskMinutes) continue;

    options.push({
      name,
      kind,
      fill,
      slack: availableMinutes - fill.minutes,
      utilization: fill.minutes / availableMinutes,
    });
  }

  if (options.length === 0) {
    /** @type {{ name: string, kind: SessionKindConfig, fill: import('./fillSession.js').FillResult }|null} */
    let fallback = null;

    for (const name of kindOrder) {
      const kind = config.session.kinds[name];
      if (!kind || availableMinutes < minTaskMinutes) continue;

      const fill = fillSession({
        pool,
        kind,
        kindName: name,
        availableMinutes,
        minTaskMinutes,
        batchSameProject,
        relaxEnergy,
      });

      if (fill.minutes > 0 && (!fallback || fill.minutes > fallback.fill.minutes)) {
        fallback = { name, kind, fill };
      }
    }

    return fallback;
  }

  const viable = options.filter((option) => option.fill.minutes >= option.kind.minMinutes);
  const ranked = (viable.length > 0 ? viable : options).sort((a, b) => {
    const utilDiff = b.utilization - a.utilization;
    if (Math.abs(utilDiff) > 0.04) return utilDiff > 0 ? 1 : -1;
    if (a.slack !== b.slack) return a.slack - b.slack;
    const index = (name) => config.session.order.indexOf(name);
    return availableMinutes >= (config.session.kinds.deep?.minMinutes ?? 75)
      ? index(a.name) - index(b.name)
      : index(b.name) - index(a.name);
  });

  const best = ranked[0];
  return { name: best.name, kind: best.kind, fill: best.fill };
}

/**
 * Start times worth considering inside one window.
 *
 * Delegates to {@link ./scoreSessionPlacement.js} so every grid position is
 * evaluated, not just window edges and peak boundaries.
 *
 * @param {Object} params
 * @param {FreeWindow} params.window
 * @param {SchedulingConfig} params.config
 * @param {Array<{ startMinutes: number, endMinutes: number }>} params.peakRanges
 * @param {number} [params.minSpanMinutes]
 * @returns {number[]}
 */
export function candidateSessionStarts({ window, config, peakRanges, minSpanMinutes }) {
  return enumerateSessionStarts({ window, config, peakRanges, minSpanMinutes });
}

/**
 * Choose where to open the next session, across every remaining window.
 *
 * Every feasible grid position inside each window is scored on session quality,
 * execution density, future flexibility, and how much idle gap the placement
 * would leave. Large unused stretches are penalised so work fills the middle of
 * available time rather than clustering at window edges.
 *
 * @param {Object} params
 * @param {FreeWindow[]} params.windows
 * @param {WorkSegment[]} params.pool
 * @param {SchedulingConfig} params.config
 * @param {Record<string, unknown>} params.slotOptions
 * @param {Array<{ startMinutes: number, endMinutes: number }>} params.peakRanges
 * @param {number} params.remainingCapacity
 * @param {boolean} params.relaxEnergy
 * @param {boolean} [params.skipKindBudgets] Ignore deep/admin sub-budget gates
 * @param {string} params.dateKey
 * @param {number} [params.dayPlannedMinutes=0]
 * @param {number} [params.dayTargetMinutes=0]
 * @param {number} [params.remainingDeepCapacity]
 * @param {number} [params.remainingAdminCapacity]
 * @returns {{
 *   windowIndex: number,
 *   startMinutes: number,
 *   slotQuality: number,
 *   energy: import('../../models/WorkSession.ts').EnergyLevel,
 *   choice: { name: string, kind: SessionKindConfig, fill: import('./fillSession.js').FillResult },
 * }|null}
 */
export function selectSessionSlot({
  windows,
  pool,
  config,
  slotOptions,
  peakRanges,
  remainingCapacity,
  relaxEnergy,
  skipKindBudgets = false,
  dateKey,
  dayPlannedMinutes = 0,
  dayTargetMinutes = 0,
  remainingDeepCapacity,
  remainingAdminCapacity,
  lastBlockedUntil = null,
}) {
  if (windows.length === 0 || pool.length === 0) return null;

  const poolMinutes = pool.reduce((sum, segment) => sum + segment.duration, 0);
  const longestSegment = pool.reduce((max, segment) => Math.max(max, segment.duration), 0);
  const longestKindMinutes = Math.max(
    ...config.session.order.map((name) => config.session.kinds[name].maxMinutes)
  );

  // The day's first session has no previous session to stay close to, so it is
  // anchored to the earliest feasible start instead. Measured once across all
  // windows so every candidate (whatever its kind) pays the same per-hour rate.
  const sel = config.session.startSelection;
  const step = Math.max(CLOCK_GRANULARITY_MINUTES, config.fill.granularityMinutes || CLOCK_GRANULARITY_MINUTES);
  const firstSessionAnchor = lastBlockedUntil == null
    ? windows
      .filter((w) => w.endMinutes - w.startMinutes >= config.fill.minTaskMinutes)
      .reduce((min, w) => Math.min(min, ceilToClockGrid(w.startMinutes, step)), Infinity)
    : null;
  const delayPenaltyPerHour = Math.max(0, sel.delayPenaltyPerHour ?? 0);
  const maxDelayPenalty = sel.maxDelayPenalty ?? Infinity;

  /** @type {any} */
  let best = null;

  windows.forEach((window, windowIndex) => {
    for (const startMinutes of candidateSessionStarts({
      window,
      config,
      peakRanges,
      minSpanMinutes: config.fill.minTaskMinutes,
    })) {
      const windowSpan = window.endMinutes - startMinutes;
      const availableMinutes = Math.min(windowSpan, remainingCapacity);
      if (availableMinutes < config.fill.minTaskMinutes) continue;

      const gatingQuality = scoreSlotQuality(
        {
          startMinutes,
          endMinutes: startMinutes + Math.min(availableMinutes, longestKindMinutes),
          dateKey,
        },
        slotOptions
      );

      const choice = chooseSession({
        config,
        pool,
        availableMinutes,
        slotQuality: gatingQuality,
        relaxEnergy,
        skipKindBudgets,
        remainingDeepCapacity,
        remainingAdminCapacity,
      });
      if (!choice || choice.fill.segments.length === 0) continue;
      if (choice.fill.minutes > remainingCapacity) continue;

      const slotQuality = scoreSlotQuality(
        { startMinutes, endMinutes: startMinutes + choice.fill.minutes, dateKey },
        slotOptions
      );

      const energy = sessionEnergy(choice.fill.segments);
      const fit = scoreTaskEnergyFit(energy, slotQuality);

      const otherWindowsMinutes = windows
        .filter((_, index) => index !== windowIndex)
        .reduce((sum, w) => sum + (w.endMinutes - w.startMinutes), 0);

      const placement = scoreSessionPlacement({
        window,
        startMinutes,
        sessionMinutes: choice.fill.minutes,
        slotQuality,
        energyFit: fit,
        config,
        poolMinutes,
        remainingCapacity,
        dayPlannedMinutes,
        dayTargetMinutes,
        otherWindowsMinutes,
        windowEndsDay: !windows.some((w) => w.startMinutes >= window.endMinutes),
      });

      const windowMinutes = window.endMinutes - window.startMinutes;
      const utilizationBonus = windowMinutes > 0
        ? (choice.fill.minutes / windowMinutes) * 8
        : 0;
      const interiorWarn = config.day.interiorGapWarnMinutes ?? 45;
      const nearPrevious = lastBlockedUntil != null
        && startMinutes >= lastBlockedUntil - config.fill.granularityMinutes
        && startMinutes - lastBlockedUntil <= config.recovery.micro.maxMinutes;
      // `lastBlockedUntil` already includes the break or transition the previous
      // session earned. A flat bonus across the whole micro band let the next
      // session open up to 15 minutes late, and the recovery sync then labelled
      // break + slack as a 25–30 minute "Recovery". Decaying one point per
      // minute keeps the bonus decisive but makes the flush start win.
      const continuationBonus = nearPrevious
        ? 52 - Math.abs(startMinutes - lastBlockedUntil)
        : 0;
      const delayPenalty = firstSessionAnchor != null && Number.isFinite(firstSessionAnchor)
        ? Math.min(maxDelayPenalty, (Math.max(0, startMinutes - firstSessionAnchor) / 60) * delayPenaltyPerHour)
        : 0;
      const isolatedBeforeGap = lastBlockedUntil != null && startMinutes < lastBlockedUntil
        ? lastBlockedUntil - (startMinutes + choice.fill.minutes)
        : 0;
      const isolatedBeforePenalty = isolatedBeforeGap > interiorWarn
        ? Math.min(60, isolatedBeforeGap / 5)
        : 0;
      const splitFromAnchor = lastBlockedUntil != null && startMinutes > lastBlockedUntil
        ? startMinutes - lastBlockedUntil
        : 0;
      const splitPenalty = splitFromAnchor > interiorWarn
        ? Math.min(55, splitFromAnchor / 4)
        : 0;
      const adjustedTotal = placement.total + utilizationBonus + continuationBonus
        - isolatedBeforePenalty - splitPenalty - delayPenalty;
      if (
        !best
        || adjustedTotal > best.score + 0.5
        || (Math.abs(adjustedTotal - best.score) <= 0.5 && placement.gap > best.gapScore)
      ) {
        best = {
          windowIndex,
          startMinutes,
          slotQuality,
          energy,
          choice,
          score: adjustedTotal,
          gapScore: placement.gap,
        };
      }
    }
  });

  return best;
}

/**
 * Remove a session's footprint from a window, returning the fragments left over.
 *
 * `from` and `to` describe everything the session consumes, including the space
 * that has to separate it from its neighbours — the caller decides how much that
 * is, because it knows whether a recovery block was booked.
 *
 * @param {FreeWindow} window
 * @param {number} from Start of the consumed span
 * @param {number} to End of the consumed span
 * @param {SchedulingConfig} config
 * @returns {FreeWindow[]}
 */
function splitWindow(window, from, to, config) {
  const minMinutes = config.fill.minTaskMinutes;

  /** @type {FreeWindow[]} */
  const parts = [];
  if (from - window.startMinutes >= minMinutes) {
    parts.push({ ...window, endMinutes: from });
  }
  if (window.endMinutes - to >= minMinutes) {
    parts.push({ ...window, startMinutes: to });
  }
  return parts;
}

/**
 * @typedef {Object} PlanDayResult
 * @property {WorkSession[]} sessions
 * @property {ExecutionBlock[]} taskBlocks
 * @property {ExecutionBlock[]} recoveryBlocks
 * @property {number} plannedMinutes Work minutes placed in this call
 */

/**
 * @param {Object} params
 * @param {string} params.dateKey
 * @param {DayPlanState} params.dayState Mutated in place as sessions are booked
 * @param {ExecutionBlock[]} params.commitmentBlocks
 * @param {SchedulingConfig} params.config
 * @param {import('../../models/ExecutionContext.ts').ExecutionContext} params.context
 * @param {number} params.capacityMinutes Budget for this call
 * @param {import('../../models/DailyCapacityModel.ts').DailyCapacityModel} [params.capacityModel]
 * @param {() => WorkSegment[]} params.nextPool Eligible segments, refreshed per session
 * @param {(segment: WorkSegment) => void} params.onPlaced
 * @param {boolean} [params.relaxEnergy=false]
 * @param {boolean} [params.windowFillMode=false]
 * @param {boolean} [params.skipKindBudgets=false]
 * @returns {PlanDayResult}
 */
export function planDaySessions({
  dateKey,
  dayState,
  commitmentBlocks,
  config,
  context,
  capacityMinutes,
  capacityModel,
  nextPool,
  onPlaced,
  relaxEnergy = false,
  windowFillMode = false,
  skipKindBudgets = false,
}) {
  /** @type {WorkSession[]} */
  const sessions = [];
  /** @type {ExecutionBlock[]} */
  const taskBlocks = [];
  /** @type {ExecutionBlock[]} */
  const recoveryBlocks = [];

  const peakHourRanges = context.constraints.peakHourRanges ?? [];
  const slotOptions = {
    peakHourRanges,
    energyProfiles: context.preferences.energyProfiles ?? [],
    executionWindowProfiles: context.preferences.executionWindowProfiles ?? [],
    workingHoursEnd: context.constraints.workingHours.endMinutes,
    dateKey,
  };
  const peakRanges = parsePeakRanges(peakHourRanges);

  const planningStart = context.planningStart ?? {
    dateKey: context.currentDate,
    minutes: context.currentTimeMinutes,
  };

  // Clamp windows to planningStart — never place work in the past.
  if (dateKey === planningStart.dateKey) {
    dayState.windows = dayState.windows
      .map((w) => ({ ...w, startMinutes: Math.max(w.startMinutes, planningStart.minutes) }))
      .filter((w) => w.endMinutes - w.startMinutes >= config.fill.minTaskMinutes);
  } else if (dateKey < planningStart.dateKey) {
    dayState.windows = [];
  }

  if (!dayState.lunchReserved) {
    dayState.lunchReserved = true;
    const lunch = reserveLunch({
      windows: dayState.windows,
      commitmentBlocks,
      config,
      dateKey,
      demandMinutes: Math.min(
        nextPool().reduce((sum, segment) => sum + segment.duration, 0),
        capacityMinutes
      ),
    });
    if (lunch) {
      dayState.windows = lunch.windows;
      dayState.lunchBlock = lunch.block;
    }
  }

  let remainingCapacity = capacityMinutes;
  let localDeepUsed = 0;
  let localAdminUsed = 0;

  while (remainingCapacity >= config.fill.minTaskMinutes) {
    const pool = nextPool();
    if (pool.length === 0) break;

    const slot = selectSessionSlot({
      windows: dayState.windows,
      pool,
      config,
      slotOptions,
      peakRanges,
      remainingCapacity,
      relaxEnergy,
      windowFillMode,
      skipKindBudgets,
      dateKey,
      dayPlannedMinutes: dayState.accumulatedFocusMinutes,
      dayTargetMinutes: capacityModel?.targetWorkloadMinutes ?? capacityMinutes,
      remainingDeepCapacity: capacityModel
        ? capacityModel.remainingDeepCapacityMinutes - localDeepUsed
        : undefined,
      remainingAdminCapacity: capacityModel
        ? capacityModel.remainingAdminCapacityMinutes - localAdminUsed
        : undefined,
      lastBlockedUntil: dayState.lastBlockedUntil,
    });
    if (!slot) {
      if (Array.isArray(context.schedulingTrace)) {
        context.schedulingTrace.push({
          type: 'no_slot',
          dateKey,
          remainingCapacity,
          windows: dayState.windows.map((window) => ({
            startMinutes: window.startMinutes,
            endMinutes: window.endMinutes,
            minutes: window.endMinutes - window.startMinutes,
          })),
          candidates: pool.map((segment) => ({
            taskId: segment.task.id,
            duration: segment.duration,
            energy: segment.energy,
          })),
          reason: pool.length === 0 ? 'empty_pool' : 'no_feasible_session',
        });
      }
      break;
    }

    if (Array.isArray(context.schedulingTrace)) {
      context.schedulingTrace.push({
        type: 'placed_session',
        dateKey,
        startMinutes: slot.startMinutes,
        minutes: slot.choice.fill.minutes,
        kind: slot.choice.name,
        taskIds: slot.choice.fill.segments.map((segment) => segment.task.id),
      });
    }

    const window = dayState.windows[slot.windowIndex];
    const sessionStart = slot.startMinutes;
    const { name, kind, fill } = slot.choice;
    const sessionId = `ses-${dateKey}-${sessionStart}-${name}`;

    /** @type {import('../../models/WorkSession.ts').SessionTaskAllocation[]} */
    const allocations = [];
    let taskCursor = sessionStart;

    fill.segments.forEach((segment, position) => {
      const endMinutes = taskCursor + segment.duration;
      const id = blockId(
        'task',
        dateKey,
        taskCursor,
        `${segment.task.id}-s${segment.segmentIndex}`
      );

      taskBlocks.push({
        id,
        type: ExecutionBlockType.TASK,
        dateKey,
        startMinutes: taskCursor,
        endMinutes,
        title: segment.segmentTotal > 1
          ? `${segment.task.title} (${segment.segmentIndex + 1}/${segment.segmentTotal})`
          : segment.task.title,
        isLocked: false,
        source: 'schedulerV1.sessions',
        taskId: segment.task.id,
        projectId: segment.task.projectId,
        sessionId,
        sessionKind: name,
        positionInSession: position + 1,
        sessionTaskCount: fill.segments.length,
      });

      allocations.push({
        taskId: segment.task.id,
        blockId: id,
        startMinutes: taskCursor,
        endMinutes,
        segmentIndex: segment.segmentIndex,
        segmentTotal: segment.segmentTotal,
        energy: segment.energy,
        projectId: segment.task.projectId ?? null,
      });

      onPlaced(segment);
      taskCursor = endMinutes + config.recovery.withinSessionMinutes;
    });

    const sessionEnd = sessionStart + fill.minutes;
    dayState.accumulatedFocusMinutes += fill.minutes;
    dayState.focusSinceRecovery += fill.minutes;
    remainingCapacity -= fill.minutes;

    if (name === 'deep') {
      localDeepUsed += fill.minutes;
    } else if (name === 'admin') {
      localAdminUsed += fill.minutes;
    } else {
      localDeepUsed += Math.round(fill.minutes * 0.6);
      localAdminUsed += Math.round(fill.minutes * 0.4);
    }

    if (name === 'deep') dayState.deepSessionsSinceRecovery += 1;

    /** @type {WorkSession} */
    const session = {
      id: sessionId,
      dateKey,
      kind: name,
      label: kind.label,
      startMinutes: sessionStart,
      endMinutes: sessionEnd,
      energy: slot.energy,
      tasks: allocations,
      window: { startMinutes: window.startMinutes, endMinutes: window.endMinutes },
      indexInDay: dayState.sessionCount,
      slotQuality: slot.slotQuality,
      recovery: null,
      relaxed: relaxEnergy,
    };

    const roomAfter = window.endMinutes - sessionEnd;
    const poolAfter = nextPool();
    const followingUrgency = estimateFollowingUrgency(poolAfter, dateKey);

    const recovery = resolveAdaptiveRecovery({
      config,
      deepSessionsSinceRecovery: dayState.deepSessionsSinceRecovery,
      accumulatedFocusMinutes: dayState.focusSinceRecovery,
      sessionMinutes: fill.minutes,
      sessionEnergy: slot.energy,
      sessionKind: name,
      sessionEndMinutes: sessionEnd,
      dayFocusMinutes: dayState.accumulatedFocusMinutes,
      roomAfterMinutes: roomAfter,
      remainingCapacity,
      followingUrgency,
      dateKey,
    });

    dayState.focusSinceBreak += fill.minutes;
    const earnedBreak = earnsRecoveryBreak({
      config,
      sessionMinutes: fill.minutes,
      focusSinceBreakMinutes: dayState.focusSinceBreak,
      recoveryKind: recovery.kind,
    });

    const worthBooking = earnedBreak && shouldEmitRecoveryBlock({
      config,
      recovery,
      roomAfterMinutes: roomAfter,
      remainingCapacity,
      hasFollowingWork: poolAfter.length > 0,
    });

    const separation = earnedBreak
      ? resolveSeparationMinutes(config, {
        recoveryKind: worthBooking ? recovery.kind : 'micro',
        recoveryMinutes: worthBooking ? recovery.minutes : undefined,
      })
      : resolveShortTransitionMinutes(config);
    let blockedUntil = sessionEnd + separation;

    if (worthBooking) {
      const isLong = recovery.kind !== 'micro';
      recoveryBlocks.push({
        id: blockId(isLong ? 'brk' : 'buf', dateKey, sessionEnd, sessionId),
        type: isLong ? ExecutionBlockType.BREAK : ExecutionBlockType.BUFFER,
        dateKey,
        startMinutes: sessionEnd,
        endMinutes: sessionEnd + recovery.minutes,
        title: isLong ? 'Recovery' : undefined,
        isLocked: true,
        source: 'schedulerV1.sessions',
        followsBlockId: allocations[allocations.length - 1]?.blockId ?? null,
        afterSessionId: sessionId,
        recoveryKind: recovery.kind,
        ...(isLong ? { breakKind: recovery.kind === 'long' ? 'long' : 'short' } : {}),
      });

      session.recovery = {
        kind: recovery.kind,
        startMinutes: sessionEnd,
        endMinutes: sessionEnd + recovery.minutes,
      };

      if (recovery.kind !== 'micro') {
        dayState.deepSessionsSinceRecovery = 0;
        dayState.focusSinceRecovery = 0;
      }
      dayState.focusSinceBreak = 0;
      blockedUntil = sessionEnd + recovery.minutes;
    }

    dayState.lastBlockedUntil = blockedUntil;
    dayState.windows = [
      ...dayState.windows.slice(0, slot.windowIndex),
      ...splitWindow(window, sessionStart - separation, blockedUntil, config),
      ...dayState.windows.slice(slot.windowIndex + 1),
    ];

    sessions.push(session);
    dayState.sessionCount += 1;
  }

  return {
    sessions,
    taskBlocks,
    recoveryBlocks,
    plannedMinutes: capacityMinutes - remainingCapacity,
  };
}
