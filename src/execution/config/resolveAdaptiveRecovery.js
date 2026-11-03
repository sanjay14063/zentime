/**
 * Profile-aware adaptive recovery — transitions, recovery blocks, and gap labelling.
 *
 * One resolver surface for scheduler, optimizer sync, and capacity helpers.
 * Reads `config.executionIntensity` only — no scattered profile checks.
 *
 * @module config/resolveAdaptiveRecovery
 */

import { activeExecutionIntensity, scaleRecoveryMinutes } from './executionIntensityProfiles.js';
import { resolveRecovery } from './schedulingConfig.js';
import { isWeekend } from '../scheduling/dailyCapacity.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Short transition between consecutive tasks (BEAST: minimal, LAX: longer).
 *
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} config
 * @returns {number}
 */
export function resolveTransitionMinutes(config) {
  const prefs = config.executionIntensity ?? activeExecutionIntensity(config);
  const { micro } = config.recovery;
  const scale = prefs.transitionPreference ?? 1;
  const base = micro.minMinutes + (micro.maxMinutes - micro.minMinutes) * 0.35;
  return clamp(Math.round(base * scale), micro.minMinutes, micro.maxMinutes);
}

/**
 * Separation reserved around a session footprint.
 *
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} config
 * @param {{ recoveryKind?: 'micro'|'medium'|'long', recoveryMinutes?: number }} [options]
 * @returns {number}
 */
export function resolveSeparationMinutes(config, { recoveryKind = 'micro', recoveryMinutes } = {}) {
  if (recoveryKind !== 'micro' && recoveryMinutes != null) {
    return recoveryMinutes;
  }
  return resolveTransitionMinutes(config);
}

/**
 * @typedef {Object} AdaptiveRecoveryInput
 * @property {import('../models/SchedulingConfig.ts').SchedulingConfig} config
 * @property {number} deepSessionsSinceRecovery
 * @property {number} accumulatedFocusMinutes Focus since last medium/long recovery
 * @property {number} sessionMinutes
 * @property {'low'|'medium'|'high'} [sessionEnergy]
 * @property {string} [sessionKind]
 * @property {number} [sessionEndMinutes]
 * @property {number} [dayFocusMinutes]
 * @property {number} [roomAfterMinutes]
 * @property {number} [remainingCapacity]
 * @property {number} [followingUrgency] 0–1
 * @property {string} [dateKey]
 */

/**
 * Adaptive recovery duration and kind after a completed session.
 *
 * @param {AdaptiveRecoveryInput} input
 * @returns {{ minutes: number, kind: 'micro'|'medium'|'long' }}
 */
export function resolveAdaptiveRecovery(input) {
  const {
    config,
    deepSessionsSinceRecovery,
    accumulatedFocusMinutes,
    sessionMinutes,
    sessionEnergy = 'medium',
    sessionKind = 'focused',
    sessionEndMinutes = 12 * 60,
    dayFocusMinutes = accumulatedFocusMinutes,
    roomAfterMinutes,
    remainingCapacity,
    followingUrgency = 0,
    dateKey,
  } = input;

  const prefs = config.executionIntensity ?? activeExecutionIntensity(config);
  const base = resolveRecovery({
    config,
    deepSessionsSinceRecovery,
    accumulatedFocusMinutes,
    sessionMinutes,
    sessionEnergy,
  });

  let { minutes, kind } = base;

  if (sessionKind === 'admin' && sessionMinutes <= 45 && sessionEnergy !== 'high') {
    if (prefs.level === 'BEAST') {
      kind = 'micro';
      minutes = Math.min(minutes, resolveTransitionMinutes(config) + 2);
    }
  }

  if (sessionKind === 'deep' && sessionMinutes >= 75 && prefs.level === 'LAX') {
    minutes += 4;
  }

  if (
    sessionKind === 'deep'
    && prefs.level === 'BEAST'
    && kind === 'medium'
    && accumulatedFocusMinutes < config.recovery.long.afterFocusMinutes * 0.85
    && deepSessionsSinceRecovery < 3
  ) {
    kind = 'micro';
    minutes = Math.max(config.recovery.micro.minMinutes, minutes - 4);
  }

  const hour = Math.floor(sessionEndMinutes / 60);
  if (hour >= 17) {
    minutes += prefs.level === 'LAX' ? 7 : prefs.level === 'BEAST' ? 2 : 4;
  } else if (hour >= 13 && hour < 16) {
    minutes += prefs.level === 'LAX' ? 4 : prefs.level === 'BEAST' ? 0 : 2;
  }

  if (dayFocusMinutes >= 300) {
    minutes += prefs.level === 'LAX' ? 5 : prefs.level === 'BEAST' ? 1 : 3;
  }

  if (prefs.level === 'LAX' && deepSessionsSinceRecovery >= 2 && kind === 'micro' && sessionEnergy === 'high') {
    kind = 'medium';
    minutes = Math.max(minutes, config.recovery.medium.minMinutes);
  }

  if (prefs.level === 'BEAST' && followingUrgency >= 0.75 && kind === 'micro') {
    minutes = Math.max(config.recovery.micro.minMinutes, minutes - 2);
  }

  if (dateKey && isWeekend(dateKey) && prefs.level === 'LAX') {
    minutes += 3;
  }

  if (roomAfterMinutes != null && remainingCapacity != null) {
    const maxAffordable = roomAfterMinutes
      - config.recovery.requireFollowingWorkMinutes
      - config.fill.minTaskMinutes;
    if (kind === 'micro' && maxAffordable < minutes) {
      minutes = Math.max(config.recovery.micro.minMinutes, maxAffordable);
    }
  }

  const activeBand = config.recovery[kind];
  const recoveryScale = prefs.recoveryPreference ?? 1;
  minutes = scaleRecoveryMinutes(minutes, activeBand, recoveryScale);

  return { minutes, kind };
}

/**
 * Has the work since the last break earned an explicit recovery block?
 *
 * - A session of at least `recovery.breakAfterSessionMinutes` always earns one.
 * - Shorter sessions earn one once focus since the last break reaches
 *   `recovery.breakAfterFocusMinutes`, so three 30-minute sessions in a row
 *   still get a break, but a single 30-minute task does not.
 * - Medium and long recovery (deep-session count, accumulated focus) always
 *   earn one; those thresholds are about fatigue, not session length.
 *
 * The thresholds come from the resolved config, so execution intensity (LAX
 * books breaks sooner, BEAST later) and user overrides apply.
 *
 * @param {Object} params
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} params.config
 * @param {number} params.sessionMinutes
 * @param {number} params.focusSinceBreakMinutes Focus since the last booked break, including this session
 * @param {'micro'|'medium'|'long'} params.recoveryKind
 * @returns {boolean}
 */
export function earnsRecoveryBreak({ config, sessionMinutes, focusSinceBreakMinutes, recoveryKind }) {
  if (recoveryKind !== 'micro') return true;
  const afterSession = config.recovery.breakAfterSessionMinutes ?? 0;
  const afterFocus = config.recovery.breakAfterFocusMinutes ?? 0;
  return sessionMinutes >= afterSession || focusSinceBreakMinutes >= afterFocus;
}

/**
 * Separation after a session that has not earned a recovery block.
 *
 * Never longer than the ordinary transition, so lowering it can only tighten a
 * day, and scaled by the profile's transition preference.
 *
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} config
 * @returns {number}
 */
export function resolveShortTransitionMinutes(config) {
  const transition = resolveTransitionMinutes(config);
  const configured = config.recovery.shortTransitionMinutes;
  if (!Number.isFinite(configured)) return transition;
  return clamp(Math.round(configured), 0, transition);
}

/**
 * Whether a recovery period should become an explicit timeline block.
 *
 * @param {Object} params
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} params.config
 * @param {{ minutes: number, kind: 'micro'|'medium'|'long' }} params.recovery
 * @param {number} params.roomAfterMinutes
 * @param {number} params.remainingCapacity
 * @param {boolean} params.hasFollowingWork
 * @returns {boolean}
 */
export function shouldEmitRecoveryBlock({
  config,
  recovery,
  roomAfterMinutes,
  remainingCapacity,
  hasFollowingWork,
}) {
  if (!hasFollowingWork) return false;
  if (recovery.minutes < config.recovery.minEmittedMinutes) return false;
  if (roomAfterMinutes < recovery.minutes + config.recovery.requireFollowingWorkMinutes) return false;
  if (remainingCapacity < config.fill.minTaskMinutes) return false;

  const prefs = config.executionIntensity ?? activeExecutionIntensity(config);

  if (recovery.kind !== 'micro') return true;

  if (prefs.level === 'BEAST') {
    return recovery.minutes >= config.recovery.minEmittedMinutes;
  }

  if (prefs.level === 'LAX') {
    return recovery.minutes >= config.recovery.minEmittedMinutes;
  }

  return recovery.minutes >= config.recovery.minEmittedMinutes;
}

/**
 * Classify an inter-task gap for explicit recovery labelling (optimizer sync).
 *
 * Gaps longer than the longest recovery band are labelled as intentional
 * free time rather than left blank.
 *
 * @param {number} gap
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} config
 * @param {{ hasFollowingWork?: boolean }} [options]
 * @returns {{ kind: 'micro'|'medium'|'long'|'free', minutes: number }|null}
 */
export function classifyGapForRecovery(gap, config, { hasFollowingWork = true } = {}) {
  if (gap < config.recovery.minEmittedMinutes || !hasFollowingWork) return null;

  const prefs = config.executionIntensity ?? activeExecutionIntensity(config);
  const { micro, medium, long } = config.recovery;
  const recoveryScale = prefs.recoveryPreference ?? 1;

  const microMax = Math.round(micro.maxMinutes * recoveryScale);
  const mediumMax = Math.round(medium.maxMinutes * recoveryScale);
  const longMax = Math.round(long.maxMinutes * recoveryScale);

  const minLabel = config.recovery.minEmittedMinutes;

  if (gap < minLabel) return null;
  if (gap <= microMax) return { kind: 'micro', minutes: gap };
  if (gap <= mediumMax) return { kind: 'medium', minutes: gap };
  if (gap <= longMax) return { kind: 'long', minutes: gap };
  return { kind: 'free', minutes: gap };
}

/**
 * @param {import('../scheduling/heuristics.js').WorkSegment[]} pool
 * @param {string} dateKey
 * @returns {number} 0–1
 */
export function estimateFollowingUrgency(pool, dateKey) {
  if (!pool.length) return 0;

  let max = 0;
  for (const segment of pool) {
    const task = segment.task;
    let urgency = (segment.priorityScore ?? 50) / 100;
    const due = task.deadline ?? task.dueDate;
    if (due === dateKey) urgency = Math.max(urgency, 0.95);
    else if (due && due <= dateKey) urgency = Math.max(urgency, 0.9);
    max = Math.max(max, urgency);
  }
  return max;
}

/**
 * Intensity-scaled recovery bands for diagnostics and scoring.
 *
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} config
 * @returns {{ micro: number, medium: number, long: number }}
 */
export function expectedRecoveryMinutesPerSession(config) {
  const prefs = config.executionIntensity ?? activeExecutionIntensity(config);
  const scale = prefs.recoveryPreference ?? 1;
  const { micro, medium } = config.recovery;
  return {
    micro: Math.round(((micro.minMinutes + micro.maxMinutes) / 2) * scale),
    medium: Math.round(((medium.minMinutes + medium.maxMinutes) / 2) * scale),
    long: Math.round(config.recovery.long.minMinutes * scale),
  };
}
