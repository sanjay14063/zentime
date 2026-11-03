/**
 * Score where a session should open inside a free window.
 *
 * The scheduler used to consider only window edges and peak boundaries, then
 * break ties toward the earliest start. That produced hollow days — work at both
 * ends of a long window with a multi-hour hole in the middle.
 *
 * Every feasible grid position is scored on session quality (energy fit and slot
 * quality), execution density, future flexibility of the fragments left behind,
 * and how much idle gap the placement creates. Large unused stretches are
 * penalised directly so the engine fills the middle of available time when
 * constraints allow.
 *
 * @module scheduling/sessions/scoreSessionPlacement
 */

/** @typedef {import('../utils.js').FreeWindow} FreeWindow */
/** @typedef {import('../../models/SchedulingConfig.ts').SchedulingConfig} SchedulingConfig */

import { resolveSeparationMinutes } from '../../config/resolveAdaptiveRecovery.js';
import { CLOCK_GRANULARITY_MINUTES, ceilToClockGrid, isClockAligned } from '../utils.js';

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Free fragments left in a window after a session footprint is removed.
 *
 * @param {FreeWindow} window
 * @param {number} blockedFrom
 * @param {number} blockedTo
 * @param {number} minMinutes
 * @returns {Array<{ startMinutes: number, endMinutes: number, minutes: number }>}
 */
export function fragmentsAfterPlacement(window, blockedFrom, blockedTo, minMinutes) {
  /** @type {Array<{ startMinutes: number, endMinutes: number, minutes: number }>} */
  const parts = [];

  if (blockedFrom - window.startMinutes >= minMinutes) {
    parts.push({
      startMinutes: window.startMinutes,
      endMinutes: blockedFrom,
      minutes: blockedFrom - window.startMinutes,
    });
  }

  if (window.endMinutes - blockedTo >= minMinutes) {
    parts.push({
      startMinutes: blockedTo,
      endMinutes: window.endMinutes,
      minutes: window.endMinutes - blockedTo,
    });
  }

  return parts;
}

/**
 * All grid-aligned starts where at least `minSpanMinutes` of work could fit.
 *
 * @param {Object} params
 * @param {FreeWindow} params.window
 * @param {SchedulingConfig} params.config
 * @param {Array<{ startMinutes: number, endMinutes: number }>} [params.peakRanges]
 * @param {number} [params.minSpanMinutes]
 * @returns {number[]}
 */
export function enumerateSessionStarts({
  window,
  config,
  peakRanges = [],
  minSpanMinutes,
}) {
  const step = Math.max(CLOCK_GRANULARITY_MINUTES, config.fill.granularityMinutes || CLOCK_GRANULARITY_MINUTES);
  const minSpan = minSpanMinutes ?? config.fill.minTaskMinutes;
  const earliest = ceilToClockGrid(window.startMinutes, step);
  const latest = window.endMinutes - minSpan;

  if (latest < earliest) return [];

  /** @type {Set<number>} */
  const starts = new Set();

  for (let start = earliest; start <= latest; start += step) {
    starts.add(start);
  }

  if (config.session.startSelection.seekPeakWindows) {
    for (const peak of peakRanges) {
      for (const boundary of [peak.startMinutes, peak.endMinutes]) {
        const aligned = isClockAligned(boundary, step)
          ? boundary
          : ceilToClockGrid(boundary, step);
        if (aligned < earliest || aligned > latest) continue;
        starts.add(aligned);
      }
    }
  }

  return [...starts].sort((a, b) => a - b);
}

/**
 * Footprint a session consumes inside its window, including separation buffers.
 *
 * @param {Object} params
 * @param {number} params.startMinutes
 * @param {number} params.sessionMinutes
 * @param {SchedulingConfig} params.config
 * @param {number} params.windowEndMinutes
 * @param {boolean} [params.bookRecovery=false]
 * @param {number} [params.recoveryMinutes]
 * @returns {{ blockedFrom: number, blockedTo: number, separation: number }}
 */
export function sessionFootprint({
  startMinutes,
  sessionMinutes,
  config,
  windowEndMinutes,
  bookRecovery = false,
  recoveryMinutes = config.recovery.micro.minMinutes,
}) {
  const separation = resolveSeparationMinutes(config, {
    recoveryKind: bookRecovery ? 'medium' : 'micro',
    recoveryMinutes: bookRecovery ? recoveryMinutes : undefined,
  });
  const sessionEnd = startMinutes + sessionMinutes;
  let blockedTo = sessionEnd + separation;

  const roomAfter = windowEndMinutes - sessionEnd;
  const couldBook = roomAfter >= recoveryMinutes + config.recovery.requireFollowingWorkMinutes;

  if (bookRecovery || couldBook) {
    blockedTo = sessionEnd + Math.max(separation, recoveryMinutes);
  }

  return {
    blockedFrom: startMinutes - separation,
    blockedTo,
    separation,
  };
}

/**
 * @param {Object} params
 * @param {FreeWindow} params.window
 * @param {number} params.blockedFrom
 * @param {number} params.blockedTo
 * @param {SchedulingConfig} params.config
 * @param {number} [params.poolMinutes=0]
 * @param {number} [params.sessionMinutes=0]
 * @param {number} [params.remainingCapacity=0]
 * @param {boolean} [params.windowEndsDay=false] No free window follows this one today
 * @returns {number} 0–100, higher is better
 */
function scoreGapShape({
  window,
  blockedFrom,
  blockedTo,
  config,
  poolMinutes = 0,
  sessionMinutes = 0,
  remainingCapacity = 0,
  windowEndsDay = false,
}) {
  const minTask = config.fill.minTaskMinutes;
  const sessionMin = config.session.minMinutes;
  const maxIdle = config.day.maxIdleGapMinutes;
  const interiorGapWarn = config.day.interiorGapWarnMinutes
    ?? config.capacity?.meaningfulRemainingMinutes
    ?? 45;
  const wasteThreshold = config.utilization?.maxFragmentMinutes
    ?? config.session.kinds.focused?.minMinutes
    ?? 30;
  const deepMin = config.session.kinds.deep?.minMinutes ?? 75;
  const demandAfter = Math.min(
    Math.max(0, poolMinutes - sessionMinutes),
    Math.max(0, remainingCapacity - sessionMinutes)
  );

  // In the day's last window the trailing fragment is not a hole: follow-on
  // sessions attach right after this one (continuation), and whatever is left is
  // the day finishing early. Only idle *before* the session can become dead
  // time. Counting the trailing fragment made a mid-window start (two half-size
  // fragments) beat starting at the window's opening, which is a main reason a
  // light day's work slid hours later.
  const fragments = fragmentsAfterPlacement(window, blockedFrom, blockedTo, minTask)
    .filter((fragment) => !(windowEndsDay && fragment.startMinutes >= blockedTo));

  if (fragments.length === 0) return 100;
  const sizes = fragments.map((fragment) => fragment.minutes);
  const maxGap = Math.max(...sizes);
  const windowSize = window.endMinutes - window.startMinutes;
  const idleTotal = sizes.reduce((sum, minutes) => sum + minutes, 0);

  let score = 100;

  // Remaining work does not occupy a hole by itself. Rank leftover size against
  // the window so a 90-minute leftover still beats a 5-hour leftover.
  if (demandAfter >= minTask) {
    score -= Math.min(70, (maxGap / Math.max(windowSize, 1)) * 55);
  } else if (maxGap > maxIdle) {
    score -= Math.min(35, ((maxGap - maxIdle) / Math.max(maxIdle, 1)) * 18);
  }

  for (const raw of sizes) {
    if (raw > wasteThreshold && raw < deepMin) {
      score -= Math.min(25, ((raw - wasteThreshold) / wasteThreshold) * 12);
    }
  }
  if (fragments.length === 2) {
    const sorted = [...sizes].sort((a, b) => a - b);
    const [smaller, larger] = sorted;
    if (demandAfter >= minTask && larger > interiorGapWarn && smaller < larger * 0.2) {
      score -= 35;
    }
  }

  const idleRatio = windowSize > 0 ? idleTotal / windowSize : 0;
  if (demandAfter >= minTask && idleRatio > 0.45 && maxGap > sessionMin * 2) {
    score -= idleRatio * 25;
  }

  return clamp(score, 0, 100);
}

/**
 * @param {Object} params
 * @param {FreeWindow} params.window
 * @param {number} params.blockedFrom
 * @param {number} params.blockedTo
 * @param {SchedulingConfig} params.config
 * @param {number} params.poolMinutes
 * @param {number} params.remainingCapacity
 * @param {number} [params.sessionMinutes=0]
 * @param {number} [params.otherWindowsMinutes=0]
 * @returns {number} 0–100
 */
function scoreFlexibility({
  window,
  blockedFrom,
  blockedTo,
  config,
  poolMinutes,
  remainingCapacity,
  sessionMinutes = 0,
  otherWindowsMinutes = 0,
}) {
  const minTask = config.fill.minTaskMinutes;
  const sessionMin = config.session.minMinutes;
  const awkwardMax = config.session.kinds.focused?.minMinutes ?? sessionMin;
  const fragments = fragmentsAfterPlacement(window, blockedFrom, blockedTo, minTask);

  let score = 55;
  // A second session-ready fragment only adds flexibility when the remaining
  // work cannot fit in the largest one. Crediting every fragment rewarded
  // opening a session mid-window (two fragments) over at its start (one equally
  // usable fragment), one of the biases that delayed light days.
  const sessionReady = fragments.filter((f) => f.minutes >= sessionMin);
  const demandAfter = Math.max(0, Math.min(poolMinutes, remainingCapacity) - sessionMinutes);
  const largestFragment = sessionReady.reduce((max, f) => Math.max(max, f.minutes), 0);
  const usefulReady = sessionReady.length >= 2 && demandAfter > largestFragment
    ? 2
    : Math.min(1, sessionReady.length);
  score += usefulReady * 12;

  const awkward = fragments.filter(
    (f) => f.minutes >= minTask && f.minutes < awkwardMax
  ).length;
  score -= awkward * 8;

  const usableMinutes = fragments.reduce((sum, f) => sum + f.minutes, 0);
  const demand = Math.min(poolMinutes, remainingCapacity);
  const remoteMinutes = Math.max(0, otherWindowsMinutes);

  if (demand >= minTask && (usableMinutes + remoteMinutes) >= sessionMin) {
    score += Math.min(20, (Math.min(usableMinutes + remoteMinutes, demand) / Math.max(demand, 1)) * 20);
  }

  const interiorGapWarn = config.day.interiorGapWarnMinutes
    ?? config.capacity?.meaningfulRemainingMinutes
    ?? 45;
  const gapThreshold = demand >= minTask ? interiorGapWarn : config.day.maxIdleGapMinutes;

  if (fragments.some((f) => f.minutes > gapThreshold)) {
    score -= demand >= minTask ? 35 : 25;
  }

  if (remoteMinutes >= demand && demand >= minTask) {
    score += 10;
  }

  return clamp(score, 0, 100);
}

/**
 * @param {Object} params
 * @param {number} params.sessionMinutes
 * @param {FreeWindow} params.window
 * @param {number} params.blockedFrom
 * @param {number} params.blockedTo
 * @param {SchedulingConfig} params.config
 * @param {number} [params.dayPlannedMinutes=0]
 * @param {number} [params.dayTargetMinutes=0]
 * @returns {number} 0–100
 */
function scoreDensity({
  sessionMinutes,
  window,
  blockedFrom,
  blockedTo,
  config,
  dayPlannedMinutes = 0,
  dayTargetMinutes = 0,
}) {
  const minTask = config.fill.minTaskMinutes;
  const windowSize = window.endMinutes - window.startMinutes;
  const fragments = fragmentsAfterPlacement(window, blockedFrom, blockedTo, minTask);
  const idleMinutes = fragments.reduce((sum, f) => sum + f.minutes, 0);

  let score = windowSize > 0 ? (sessionMinutes / windowSize) * 70 : 50;

  if (idleMinutes > config.day.maxIdleGapMinutes) {
    score -= Math.min(45, (idleMinutes / Math.max(windowSize, 1)) * 45);
  }

  if (dayTargetMinutes > 0 && dayPlannedMinutes / dayTargetMinutes < 0.6) {
    if (idleMinutes > sessionMinutes) score -= 10;
  }

  return clamp(score, 0, 100);
}

/**
 * Combined placement score for one candidate start.
 *
 * @param {Object} params
 * @param {FreeWindow} params.window
 * @param {number} params.startMinutes
 * @param {number} params.sessionMinutes
 * @param {number} params.slotQuality 0–100
 * @param {number} params.energyFit 0–100
 * @param {SchedulingConfig} params.config
 * @param {number} params.poolMinutes
 * @param {number} params.remainingCapacity
 * @param {number} [params.dayPlannedMinutes]
 * @param {number} [params.dayTargetMinutes]
 * @param {number} [params.otherWindowsMinutes=0]
 * @param {boolean} [params.windowEndsDay=false] No free window follows this one today
 * @returns {{ total: number, gap: number, flexibility: number, density: number, quality: number }}
 */
export function scoreSessionPlacement({
  window,
  startMinutes,
  sessionMinutes,
  slotQuality,
  energyFit,
  config,
  poolMinutes,
  remainingCapacity,
  dayPlannedMinutes = 0,
  dayTargetMinutes = 0,
  otherWindowsMinutes = 0,
  windowEndsDay = false,
}) {
  const sel = config.session.startSelection;
  const { blockedFrom, blockedTo } = sessionFootprint({
    startMinutes,
    sessionMinutes,
    config,
    windowEndMinutes: window.endMinutes,
  });

  const qualityWeight = sel.qualityWeight ?? sel.energyFitWeight ?? 0.35;
  const densityWeight = sel.densityWeight ?? 0.25;
  const flexibilityWeight = sel.flexibilityWeight ?? 0.20;
  const gapWeight = sel.gapPenaltyWeight ?? 0.20;
  const weightSum = qualityWeight + densityWeight + flexibilityWeight + gapWeight;

  const quality = clamp(
    energyFit * qualityWeight + slotQuality * (1 - qualityWeight),
    0,
    100
  );
  const density = scoreDensity({
    sessionMinutes,
    window,
    blockedFrom,
    blockedTo,
    config,
    dayPlannedMinutes,
    dayTargetMinutes,
  });
  const flexibility = scoreFlexibility({
    window,
    blockedFrom,
    blockedTo,
    config,
    poolMinutes,
    remainingCapacity,
    sessionMinutes,
    otherWindowsMinutes,
  });
  const gap = scoreGapShape({
    window,
    blockedFrom,
    blockedTo,
    config,
    poolMinutes,
    sessionMinutes,
    remainingCapacity,
    otherWindowsMinutes,
    windowEndsDay,
  });

  const total = (
    quality * qualityWeight
    + density * densityWeight
    + flexibility * flexibilityWeight
    + gap * gapWeight
  ) / Math.max(weightSum, 1);

  return { total, gap, flexibility, density, quality };
}
