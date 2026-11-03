/**
 * Whole-day shape metrics — the unit the optimizer scores.
 *
 * A schedule is judged by the days it produces, not by the individual placements
 * inside them. Two schedules can place every task in an equally good slot and
 * still differ enormously as days to live: one runs three sessions back to back
 * with breaks between them, the other scatters the same work either side of a
 * four-hour hole. This module measures that difference.
 *
 * For each day it derives:
 *
 * - **productive / available minutes** and the resulting execution density
 * - **session continuity** — is the work consolidated or fragmented
 * - **project variety** and **context switching**
 * - **break quality** — are the gaps between sessions real recovery
 * - **recovery adequacy** — is there enough rest for the focus load
 * - shape faults: long idle gaps, isolated tasks, work only at the day's edges
 *
 * Every fault is reported with whether it was *avoidable*. A four-hour hole
 * between two commitments that nothing in the plan could fill is not a bad
 * schedule, it is a bad day; penalising it would only push the optimizer to
 * make some other day worse. Avoidability is judged against the work actually
 * on the plan: a gap is avoidable when some task booked on another day is short
 * enough to fit inside it.
 *
 * @module optimization/dayShape
 */

import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import {
  expectedRecoveryMinutesPerSession,
  resolveShortTransitionMinutes,
} from '../config/resolveAdaptiveRecovery.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { computeDailyCapacityModel } from '../scheduling/dailyCapacity.js';
import {
  groupBlocksIntoSessions,
  sessionGapMinutes,
  sessionWorkMinutes,
} from '../scheduling/sessions/groupSessions.js';
import {
  annotateWindowsWithQuality,
  computeEffectiveAvailableMinutes,
} from '../scheduling/slotQuality.js';
import { carveFreeWindows, ceilToClockGrid, clippedMinutes } from '../scheduling/utils.js';
import { estimateBlockCognitiveLoad, getWorkTheme, scoreDayThemeBalance } from './heuristics.js';
import { blockDuration, getCommitmentBlocks, getTaskBlocks } from './timelineUtils.js';

/** @typedef {import('../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/SchedulingConfig.ts').SchedulingConfig} SchedulingConfig */
/** @typedef {import('./buildTaskContext.js').TaskContextEntry} TaskContextEntry */
/** @typedef {import('./dayShape.ts').DayShape} DayShape */
/** @typedef {import('./dayShape.ts').ScheduleShape} ScheduleShape */

const DEFAULT_WORKING_HOURS = { startMinutes: 480, endMinutes: 1200 };

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Neutral score for a dimension a day cannot express an opinion on — a day with
 * no work has no continuity, good or bad.
 */
const NEUTRAL = 50;

/**
 * @param {ExecutionContext|undefined} executionContext
 * @returns {{ startMinutes: number, endMinutes: number }}
 */
function workingHoursOf(executionContext) {
  const hours = executionContext?.constraints?.workingHours;
  if (!hours || hours.endMinutes <= hours.startMinutes) return DEFAULT_WORKING_HOURS;
  return hours;
}

/**
 * @param {ExecutionBlock[]} blocks
 * @returns {ExecutionBlock[]}
 */
function recoveryBlocksOf(blocks) {
  // "Recovery / Free time" labels an interior stretch longer than any recovery
  // band. It is idle time with a name, not rest: counting it as recovery both
  // rewarded opening holes and hid them from the idle-gap measure and compaction.
  return blocks.filter(
    (b) => (b.type === ExecutionBlockType.BREAK || b.type === ExecutionBlockType.BUFFER)
      && b.recoveryKind !== 'free'
  );
}

/**
 * First minute work could still be placed on `dateKey`.
 *
 * On the planning-start day, time before "now" is not idle capacity. Counting
 * it made a plan built at 12:15 look like a four-hour late start, and pointed
 * compaction at slots the hard-constraint check then rejects.
 *
 * @param {string} dateKey
 * @param {ExecutionContext|undefined} executionContext
 * @param {number} dayStart
 * @returns {number}
 */
export function schedulableDayStart(dateKey, executionContext, dayStart) {
  const start = executionContext?.planningStart;
  if (!start || start.dateKey !== dateKey || !Number.isFinite(start.minutes)) return dayStart;
  return Math.max(dayStart, ceilToClockGrid(start.minutes));
}

/**
 * Shortest task block booked on any other day.
 *
 * Used as the avoidability test: an unused stretch at least this long could have
 * held work the plan already contains, so leaving it empty was a choice.
 *
 * @param {ExecutionTimeline} timeline
 * @returns {Map<string, number>} dateKey → shortest movable duration elsewhere
 */
function shortestMovableElsewhere(timeline) {
  const sorted = getTaskBlocks(timeline.blocks)
    .filter((block) => !block.locked)
    .map((block) => ({ dateKey: block.dateKey, minutes: blockDuration(block) }))
    .sort((a, b) => a.minutes - b.minutes);

  /** @type {Map<string, number>} */
  const result = new Map();
  for (const day of timeline.days) {
    const match = sorted.find((entry) => entry.dateKey !== day.dateKey);
    result.set(day.dateKey, match?.minutes ?? Infinity);
  }

  return result;
}

/**
 * Split a day's unused stretches into leading, interior and trailing idle.
 *
 * The three are not equivalent. A hole between two work stretches delays
 * everything after it; idle at the end of the day just means the work finished
 * early, which is what we want.
 *
 * @param {Array<{ startMinutes: number, endMinutes: number }>} windows Unused stretches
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
 * Penalty for genuine unused capacity below the sustainable target (0–100).
 *
 * Only applies when work on another day could fill the remaining room. Does not
 * penalize trailing idle (finishing early), recovery-sized gaps, or days where
 * nothing movable could fit.
 *
 * @param {Object} params
 * @param {boolean} params.hasWork
 * @param {boolean} params.scorable
 * @param {number} params.productiveMinutes
 * @param {number} params.sustainableTargetMinutes
 * @param {number} params.availableMinutes
 * @param {boolean} params.couldFitMoreWork
 * @param {number} params.avoidableIdleMinutes
 * @param {number} params.leadingIdleMinutes
 * @param {number|null} params.recoveryRaw
 * @param {number|null} params.breakQualityRaw
 * @param {SchedulingConfig} params.config
 * @returns {number|null}
 */
function computeCapacityUtilizationPenalty({
  hasWork,
  scorable,
  productiveMinutes,
  sustainableTargetMinutes,
  availableMinutes,
  couldFitMoreWork,
  avoidableIdleMinutes,
  leadingIdleMinutes,
  recoveryRaw,
  breakQualityRaw,
  config,
}) {
  if (!hasWork || !scorable) return null;

  const target = sustainableTargetMinutes;
  if (target <= 0) return null;

  const meaningfulRemaining = config.capacity.meaningfulRemainingMinutes ?? 25;
  const remainingTarget = Math.max(0, target - productiveMinutes);
  if (!couldFitMoreWork) return null;

  const { long } = config.recovery;
  const interiorGapWarn = config.day.interiorGapWarnMinutes ?? 45;

  const leadingExcess = Math.max(0, leadingIdleMinutes - long.maxMinutes);

  // Only genuine unused interior/leading capacity — never trailing idle alone.
  const hasInteriorUnused = avoidableIdleMinutes >= interiorGapWarn;
  const hasLeadingUnused = leadingExcess >= interiorGapWarn;
  if (!hasInteriorUnused && !hasLeadingUnused) return null;

  const interiorSeverity = hasInteriorUnused
    ? clamp((avoidableIdleMinutes / Math.max(target, 1)) * 150, 0, 100)
    : 0;

  const leadingSeverity = hasLeadingUnused
    ? clamp((leadingExcess / Math.max(availableMinutes, 1)) * 200, 0, 100)
    : 0;

  const shortfallAmplifier = remainingTarget >= meaningfulRemaining
    ? clamp(0.5 + (remainingTarget / target) * 0.5, 0.5, 1)
    : 0.5;

  const recoveryMitigation = recoveryRaw != null && breakQualityRaw != null
    ? clamp(((recoveryRaw + breakQualityRaw) / 200) * 0.4, 0, 0.4)
    : 0;

  let raw = clamp(
    (interiorSeverity * 0.6 + leadingSeverity * 0.4) * shortfallAmplifier,
    0,
    100,
  );

  raw *= (1 - recoveryMitigation);

  const whitespace = config.executionIntensity?.whitespacePreference ?? 1;
  const whitespaceMitigation = clamp((whitespace - 1) * 0.35, 0, 0.25);
  raw *= (1 - whitespaceMitigation);

  return raw >= 8 ? raw : null;
}

/**
 * How much recovery a day's work load calls for, in minutes.
 *
 * @param {Object} params
 * @param {Array<{ minutes: number }>} params.sessions
 * @param {number} params.productiveMinutes
 * @param {number} params.deepSessions
 * @param {SchedulingConfig} params.config
 * @returns {number}
 */
function expectedRecoveryMinutes({ sessions, productiveMinutes, deepSessions, config }) {
  const { medium, long } = config.recovery;
  const deepMax = config.session.kinds.deep?.maxMinutes ?? 90;
  const perSession = expectedRecoveryMinutesPerSession(config);
  const afterSession = config.recovery.breakAfterSessionMinutes ?? 0;
  const afterFocus = config.recovery.breakAfterFocusMinutes ?? 0;

  // Same rule the planner books by (`earnsRecoveryBreak`): a micro break is
  // owed after a long session or once short sessions accumulate enough focus,
  // and only between sessions that are actually adjacent. A separation longer
  // than any recovery band (a class, a long gap) is already rest. Expecting a
  // break after every session rewarded the optimizer for undoing compact
  // layouts, e.g. moving a task out of a short window between two commitments.
  let expected = 0;
  let focusSinceBreak = 0;
  for (let i = 0; i < sessions.length - 1; i += 1) {
    focusSinceBreak += sessions[i].minutes;
    const gap = sessions[i + 1].startMinutes - sessions[i].endMinutes;
    if (gap > long.maxMinutes) {
      focusSinceBreak = 0;
      continue;
    }
    if (sessions[i].minutes >= afterSession || focusSinceBreak >= afterFocus) {
      expected += perSession.micro;
      focusSinceBreak = 0;
    }
  }

  for (const session of sessions) {
    const overruns = Math.max(0, Math.ceil(session.minutes / deepMax) - 1);
    expected += overruns * perSession.micro;
  }

  if (deepSessions >= medium.afterDeepSessions) expected += perSession.medium;
  if (productiveMinutes >= long.afterFocusMinutes) expected += perSession.long;

  return expected;
}

/**
 * Score the gaps between a day's sessions as recovery (0–100).
 *
 * Sessions running straight into each other leave no room to detach; gaps longer
 * than the longest configured recovery are not breaks at all and are left to the
 * idle-gap measure.
 *
 * A gap is judged against the break the previous work earned (see
 * `earnsRecoveryBreak`): a short session only owes a transition. A separation
 * filled by commitments is full rest; an idle one is left to the idle measure.
 *
 * @param {Array<{ startMinutes: number, endMinutes: number, minutes: number }>} sessions
 * @param {ExecutionBlock[]} recovery
 * @param {ExecutionBlock[]} commitments
 * @param {SchedulingConfig} config
 * @returns {number|null} null when the day has nothing to space out
 */
function scoreBreakQuality(sessions, recovery, commitments, config) {
  if (sessions.length < 2) return null;

  const { micro, long } = config.recovery;
  const afterSession = config.recovery.breakAfterSessionMinutes ?? 0;
  const afterFocus = config.recovery.breakAfterFocusMinutes ?? 0;
  const shortTransition = resolveShortTransitionMinutes(config);
  let total = 0;
  let counted = 0;
  let focusSinceBreak = 0;

  for (let i = 1; i < sessions.length; i += 1) {
    const previous = sessions[i - 1];
    const gap = sessions[i].startMinutes - previous.endMinutes;
    focusSinceBreak += previous.minutes ?? (previous.endMinutes - previous.startMinutes);

    if (gap > long.maxMinutes) {
      focusSinceBreak = 0;
      const committed = clippedMinutes(commitments, previous.endMinutes, sessions[i].startMinutes);
      if (gap - committed <= long.maxMinutes) {
        counted += 1;
        total += 100;
      }
      continue;
    }

    const earned = (previous.minutes ?? 0) >= afterSession || focusSinceBreak >= afterFocus;
    const required = earned ? micro.minMinutes : shortTransition;
    if (gap >= micro.minMinutes) focusSinceBreak = 0;

    counted += 1;
    let score = gap >= required ? 100 : 40;

    // A gap the engine never marked as recovery shows up as dead air in the UI,
    // so the user has nothing telling them it is theirs to take.
    const marked = recovery.some(
      (b) => b.startMinutes < sessions[i].startMinutes && b.endMinutes > sessions[i - 1].endMinutes
    );
    if (!marked) score *= 0.8;

    total += score;
  }

  return counted > 0 ? total / counted : null;
}

/**
 * Fault: work sitting only at the two ends of the day with a hollow middle.
 *
 * @param {Object} params
 * @param {ExecutionBlock[]} params.tasks
 * @param {ExecutionBlock[]} params.commitments
 * @param {{ startMinutes: number, endMinutes: number }} params.workingHours
 * @param {SchedulingConfig} params.config
 */
function detectEdgeClustering({ tasks, commitments, workingHours, config }) {
  const span = workingHours.endMinutes - workingHours.startMinutes;
  const band = Math.round(span * config.day.edgeBandRatio);
  const middleStart = workingHours.startMinutes + band;
  const middleEnd = workingHours.endMinutes - band;

  if (band <= 0 || middleEnd - middleStart < config.session.minMinutes) {
    return { clustered: false, forced: false, middleWorkMinutes: 0 };
  }

  const earlyWork = clippedMinutes(tasks, workingHours.startMinutes, middleStart);
  const lateWork = clippedMinutes(tasks, middleEnd, workingHours.endMinutes);
  const middleWork = clippedMinutes(tasks, middleStart, middleEnd);
  const middleCommitment = clippedMinutes(commitments, middleStart, middleEnd);

  const clustered = earlyWork > 0 && lateWork > 0 && middleWork === 0;
  const forced = middleCommitment >= (middleEnd - middleStart) * 0.5;

  return { clustered, forced, middleWorkMinutes: middleWork };
}

/**
 * Measure and score one day of a schedule.
 *
 * @param {Object} params
 * @param {ExecutionTimeline} params.timeline
 * @param {string} params.dateKey
 * @param {Map<string, TaskContextEntry>} [params.taskContext]
 * @param {ExecutionContext} [params.executionContext]
 * @param {SchedulingConfig} [params.config]
 * @param {number} [params.shortestMovableMinutes] Shortest task booked elsewhere.
 *   Derived from the timeline when omitted; `computeScheduleShape` passes it in
 *   so a whole horizon does not recompute it once per day.
 * @returns {DayShape}
 */
export function computeDayShape({
  timeline,
  dateKey,
  taskContext = new Map(),
  executionContext,
  config = resolveSchedulingConfig(executionContext?.schedulingConfig),
  shortestMovableMinutes = shortestMovableElsewhere(timeline).get(dateKey) ?? Infinity,
}) {
  const workingHours = workingHoursOf(executionContext);
  const { startMinutes: dayStart, endMinutes: dayEnd } = workingHours;

  const dayBlocks = timeline.blocks.filter((b) => b.dateKey === dateKey);
  const commitments = getCommitmentBlocks(dayBlocks);
  const tasks = getTaskBlocks(dayBlocks).sort((a, b) => a.startMinutes - b.startMinutes);
  const recovery = recoveryBlocksOf(dayBlocks);

  const commitmentMinutes = clippedMinutes(commitments, dayStart, dayEnd);
  const availableMinutes = Math.max(0, (dayEnd - dayStart) - commitmentMinutes);
  const productiveMinutes = clippedMinutes(tasks, dayStart, dayEnd);
  const recoveryMinutes = clippedMinutes(recovery, dayStart, dayEnd);

  // Capacity is quality-weighted where we know the user's rhythm, so a day whose
  // free time is all late evening is not expected to hold as much work.
  const freeWindows = carveFreeWindows(dateKey, commitments, dayStart, dayEnd, 1);
  const slotOptions = {
    peakHourRanges: executionContext?.constraints?.peakHourRanges ?? [],
    energyProfiles: executionContext?.preferences?.energyProfiles ?? [],
    executionWindowProfiles: executionContext?.preferences?.executionWindowProfiles ?? [],
    dateKey,
  };
  const hasProfileData = slotOptions.peakHourRanges.length > 0
    || slotOptions.energyProfiles.length > 0
    || slotOptions.executionWindowProfiles.length > 0;
  const effectiveAvailableMinutes = hasProfileData && availableMinutes > 0
    ? computeEffectiveAvailableMinutes(
      annotateWindowsWithQuality(freeWindows, slotOptions),
      slotOptions
    )
    : availableMinutes;

  const capacity = computeDailyCapacityModel({
    availableMinutes,
    effectiveAvailableMinutes,
    commitmentMinutes,
    plannedMinutes: productiveMinutes,
    cognitiveLoad: tasks.reduce((sum, b) => sum + estimateBlockCognitiveLoad(b, taskContext), 0),
    dateKey,
    windows: freeWindows,
    peakHourRanges: executionContext?.constraints?.peakHourRanges ?? [],
    config,
  });

  const sessions = groupBlocksIntoSessions(tasks, sessionGapMinutes(config)).map((session) => ({
    startMinutes: session.startMinutes,
    endMinutes: session.endMinutes,
    minutes: sessionWorkMinutes(session),
    blocks: session.blocks,
  }));

  const deepMin = config.session.kinds.deep?.minMinutes ?? 75;
  const deepSessions = sessions.filter((s) => s.minutes >= deepMin).length;

  const firstWorkStart = tasks.length > 0
    ? Math.max(dayStart, tasks[0].startMinutes)
    : dayEnd;
  const lastWorkEnd = tasks.length > 0
    ? Math.min(dayEnd, Math.max(...tasks.map((t) => t.endMinutes)))
    : dayStart;

  const unusedWindows = carveFreeWindows(
    dateKey,
    [...commitments, ...tasks, ...recovery],
    schedulableDayStart(dateKey, executionContext, dayStart),
    dayEnd,
    1
  );
  const idle = classifyIdle(unusedWindows, firstWorkStart, lastWorkEnd);

  const { long } = config.recovery;
  const idleGaps = idle.interior.map((gap) => ({
    startMinutes: gap.startMinutes,
    endMinutes: gap.endMinutes,
    minutes: gap.minutes,
    /** Beyond the longest legitimate recovery, a gap stops being a break. */
    excessMinutes: Math.max(0, gap.minutes - long.maxMinutes),
    avoidable: gap.minutes >= shortestMovableMinutes,
  }));

  const largestFreeWindow = unusedWindows.reduce(
    (max, w) => Math.max(max, w.endMinutes - w.startMinutes),
    0
  );
  const couldFitMoreWork = shortestMovableMinutes <= largestFreeWindow;

  // `couldFitMoreWork` asks whether work from *another* day would fit here, so
  // it is always false when every task already sits on this day, the common
  // light-day case. A late start is avoidable when this day's own first session
  // could open earlier: it is not locked, and some leading idle stretch (after
  // any task-level earliest-start constraint) holds the whole session.
  const firstSession = sessions[0];
  let firstSessionCouldStartEarlier = false;
  if (firstSession && !firstSession.blocks.some((b) => b.isLocked)) {
    const span = firstSession.endMinutes - firstSession.startMinutes;
    const notBefore = firstSession.blocks.reduce((latest, b) => {
      const earliest = taskContext.get(b.taskId ?? '')?.earliestStartMinutes;
      return Number.isFinite(earliest) ? Math.max(latest, earliest) : latest;
    }, -Infinity);
    firstSessionCouldStartEarlier = unusedWindows.some((w) => (
      w.endMinutes <= firstWorkStart
      && w.endMinutes - Math.max(w.startMinutes, notBefore) >= span
    ));
  }
  const leadingIdleAvoidable = couldFitMoreWork || firstSessionCouldStartEarlier;

  // Work marooned between long empty stretches. At the day's edges the free time
  // is measured net of commitments, so a task wedged between two commitments is
  // not treated as isolated.
  const isolatedSessions = sessions.filter((session, index) => {
    if (session.minutes >= config.day.isolatedSessionMinutes) return false;
    const gapBefore = index === 0
      ? (session.startMinutes - dayStart)
        - clippedMinutes(commitments, dayStart, session.startMinutes)
      : session.startMinutes - sessions[index - 1].endMinutes;
    const gapAfter = index === sessions.length - 1
      ? (dayEnd - session.endMinutes)
        - clippedMinutes(commitments, session.endMinutes, dayEnd)
      : sessions[index + 1].startMinutes - session.endMinutes;
    return gapBefore > long.maxMinutes && gapAfter > long.maxMinutes;
  }).length;

  const edge = detectEdgeClustering({ tasks, commitments, workingHours, config });

  const themes = [...new Set(tasks.map((b) => getWorkTheme(b, taskContext)))];
  const projectIds = [...new Set(tasks.map((b) => b.projectId ?? 'inbox'))];

  let switchWeight = 0;
  for (let i = 1; i < tasks.length; i += 1) {
    if (getWorkTheme(tasks[i], taskContext) === getWorkTheme(tasks[i - 1], taskContext)) continue;
    // Switching mid-session costs more than switching after a break.
    const sameSession = sessions.some(
      (s) => s.blocks.includes(tasks[i]) && s.blocks.includes(tasks[i - 1])
    );
    switchWeight += sameSession ? 1 : 0.5;
  }
  const switchRatio = tasks.length > 1 ? switchWeight / (tasks.length - 1) : 0;

  const scorable = availableMinutes >= config.fill.minTaskMinutes;
  const hasWork = productiveMinutes > 0;

  const target = capacity.targetWorkloadMinutes;
  const densityRaw = !hasWork || target <= 0
    ? null
    : clamp((productiveMinutes / target) * 100, 0, 100);

  const minSessions = hasWork
    ? Math.max(1, Math.ceil(productiveMinutes / (config.session.kinds.deep?.maxMinutes ?? 90)))
    : 0;
  const continuityRaw = hasWork
    ? clamp((minSessions / Math.max(minSessions, sessions.length)) * 100, 0, 100)
    : null;

  const varietyRaw = hasWork
    ? scoreDayThemeBalance(themes, tasks.length, config.day.projectVariety)
    : null;

  const breakQualityRaw = scoreBreakQuality(sessions, recovery, commitments, config);

  const expectedRecovery = expectedRecoveryMinutes({
    sessions,
    productiveMinutes,
    deepSessions,
    config,
  });
  const recoveryRaw = !hasWork
    ? null
    : expectedRecovery > 0
      ? clamp((recoveryMinutes / expectedRecovery) * 100, 0, 100)
      : 100;

  const idleSpan = Math.max(1, config.day.maxIdleGapMinutes - long.maxMinutes);
  const interiorGapWarn = config.day.interiorGapWarnMinutes ?? 45;
  const avoidableGaps = idleGaps.filter((g) => g.avoidable && (
    g.excessMinutes > 0 || (couldFitMoreWork && g.minutes >= interiorGapWarn)
  ));
  const worstGapSeverity = avoidableGaps.reduce(
    (worst, g) => Math.max(worst, clamp((g.excessMinutes / idleSpan) * 100, 0, 100)),
    0
  );
  const avoidableIdleMinutes = avoidableGaps.reduce((sum, g) => sum + g.minutes, 0);
  const idleShareSeverity = availableMinutes > 0
    ? clamp((avoidableIdleMinutes / availableMinutes) * 200, 0, 100)
    : 0;
  const lateStartSeverity = leadingIdleAvoidable
    ? clamp(((idle.leadingMinutes - long.maxMinutes) / idleSpan) * 100, 0, 100)
    : 0;
  const idlePenaltyRaw = hasWork
    ? clamp(worstGapSeverity * 0.5 + idleShareSeverity * 0.3 + lateStartSeverity * 0.2, 0, 100)
    : null;

  const loneSmallDay = hasWork
    && sessions.length === 1
    && sessions[0].minutes < config.day.isolatedSessionMinutes
    && availableMinutes >= config.day.isolatedSessionMinutes * 2
    && couldFitMoreWork;
  const isolationPenaltyRaw = hasWork
    ? clamp(
      (loneSmallDay ? 45 : 0)
      + isolatedSessions * 25
      + (edge.clustered && !edge.forced ? 55 : 0),
      0,
      100
    )
    : null;

  const switchPenaltyRaw = hasWork
    ? clamp((100 - (varietyRaw ?? NEUTRAL)) * 0.5 + switchRatio * 100 * 0.5, 0, 100)
    : null;

  const overloadPenaltyRaw = !hasWork || target <= 0
    ? null
    : clamp(((productiveMinutes / target) - 1) * 200, 0, 100);

  const capacityUtilizationPenaltyRaw = computeCapacityUtilizationPenalty({
    hasWork,
    scorable,
    productiveMinutes,
    sustainableTargetMinutes: target,
    availableMinutes,
    couldFitMoreWork,
    avoidableIdleMinutes,
    leadingIdleMinutes: idle.leadingMinutes,
    recoveryRaw,
    breakQualityRaw,
    config,
  });

  return {
    dateKey,
    scorable,
    hasWork,

    productiveMinutes,
    availableMinutes,
    effectiveAvailableMinutes,
    commitmentMinutes,
    recoveryMinutes,
    idleMinutes: idle.interior.reduce((s, g) => s + g.minutes, 0)
      + idle.leadingMinutes
      + idle.trailingMinutes,
    leadingIdleMinutes: idle.leadingMinutes,
    trailingIdleMinutes: idle.trailingMinutes,
    interiorIdleMinutes: idle.interior.reduce((s, g) => s + g.minutes, 0),
    avoidableIdleMinutes,

    sustainableTargetMinutes: target,
    hardCeilingMinutes: capacity.hardCeilingMinutes,
    utilization: availableMinutes > 0 ? productiveMinutes / availableMinutes : 0,

    sessions,
    sessionCount: sessions.length,
    deepSessions,
    taskCount: tasks.length,
    firstWorkStart: hasWork ? firstWorkStart : null,
    lastWorkEnd: hasWork ? lastWorkEnd : null,

    idleGaps,
    largestIdleGapMinutes: idleGaps.reduce((max, g) => Math.max(max, g.minutes), 0),
    isolatedSessionCount: isolatedSessions,
    loneSmallDay,
    edgeClustered: edge.clustered,
    edgeClusteringForced: edge.forced,
    couldFitMoreWork,
    firstSessionCouldStartEarlier,

    themes,
    projectIds,
    projectCount: projectIds.length,
    contextSwitchRatio: switchRatio,
    expectedRecoveryMinutes: expectedRecovery,

    scores: {
      density: densityRaw,
      continuity: continuityRaw,
      variety: varietyRaw,
      breakQuality: breakQualityRaw,
      recovery: recoveryRaw,
      idle: idlePenaltyRaw,
      isolation: isolationPenaltyRaw,
      contextSwitching: switchPenaltyRaw,
      overload: overloadPenaltyRaw,
      capacityUtilization: capacityUtilizationPenaltyRaw,
    },
  };
}

/**
 * Measure every day of a schedule and aggregate the day-level view.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Object} [options]
 * @param {Map<string, TaskContextEntry>} [options.taskContext]
 * @param {ExecutionContext} [options.executionContext]
 * @returns {ScheduleShape}
 */
export function computeScheduleShape(timeline, options = {}) {
  const config = resolveSchedulingConfig(options.executionContext?.schedulingConfig);
  const movable = shortestMovableElsewhere(timeline);

  const days = timeline.days.map((day) => computeDayShape({
    timeline,
    dateKey: day.dateKey,
    taskContext: options.taskContext,
    executionContext: options.executionContext,
    config,
    shortestMovableMinutes: movable.get(day.dateKey) ?? Infinity,
  }));

  const productiveMinutes = days.reduce((s, d) => s + d.productiveMinutes, 0);
  const availableMinutes = days.reduce((s, d) => s + d.availableMinutes, 0);
  const sustainableTargetMinutes = days.reduce((s, d) => s + d.sustainableTargetMinutes, 0);

  return {
    config,
    days,
    activeDays: days.filter((d) => d.hasWork).length,
    scorableDays: days.filter((d) => d.scorable).length,
    productiveMinutes,
    availableMinutes,
    sustainableTargetMinutes,
    recoveryMinutes: days.reduce((s, d) => s + d.recoveryMinutes, 0),
    density: sustainableTargetMinutes > 0 ? productiveMinutes / sustainableTargetMinutes : 0,
  };
}

/**
 * Weighted mean of a day-level score across the days that express it.
 *
 * Days are weighted by how much work they hold, so a day with twenty minutes of
 * admin cannot outvote a full one. Days where the dimension does not apply are
 * skipped rather than counted as zero.
 *
 * @param {DayShape[]} days
 * @param {keyof DayShape['scores']} key
 * @param {Object} [options]
 * @param {number} [options.fallback] Returned when no day expresses the score
 * @param {(day: DayShape) => number} [options.weight]
 * @returns {number}
 */
export function aggregateDayScore(days, key, options = {}) {
  const fallback = options.fallback ?? NEUTRAL;
  const weightOf = options.weight ?? ((day) => Math.max(1, day.productiveMinutes));

  let weighted = 0;
  let weight = 0;

  for (const day of days) {
    const score = day.scores[key];
    if (score == null) continue;
    const w = weightOf(day);
    if (w <= 0) continue;
    weighted += score * w;
    weight += w;
  }

  return weight > 0 ? clamp(weighted / weight, 0, 100) : fallback;
}
