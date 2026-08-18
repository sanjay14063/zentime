/**
 * Daily Capacity Model — shared by scheduler and optimizer.
 *
 * Each day exposes a full capacity profile: available time, deep/admin budgets,
 * recovery requirements, commitment load, current task load, and a target workload
 * the scheduler works toward. The objective is sustainable completed work — not
 * simply maximizing occupied calendar time.
 *
 * @module scheduling/dailyCapacity
 */

import { DEFAULT_SCHEDULING_CONFIG } from '../config/schedulingConfig.js';
import { parsePeakRanges, peakOverlapRatio } from './slotQuality.js';

/**
 * @param {string} dateKey YYYY-MM-DD
 * @returns {number} 0=Sun … 6=Sat
 */
export function getDayOfWeek(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

/** @param {string} dateKey */
export function isWeekend(dateKey) {
  const dow = getDayOfWeek(dateKey);
  return dow === 0 || dow === 6;
}

/** @param {string} dateKey */
export function isMonday(dateKey) {
  return getDayOfWeek(dateKey) === 1;
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Dynamic sustainable utilization target for a day.
 *
 * @param {Object} params
 * @param {number} params.availableMinutes
 * @param {number} [params.commitmentMinutes]
 * @param {string} params.dateKey
 * @param {boolean} [params.isHoliday]
 * @returns {number} 0–1
 */
export function getSustainableUtilizationTarget({
  availableMinutes,
  commitmentMinutes = 0,
  dateKey,
  isHoliday = false,
  config = DEFAULT_SCHEDULING_CONFIG,
}) {
  if (availableMinutes <= 0) return 0;

  const totalDaySpan = availableMinutes + commitmentMinutes;
  const commitmentRatio = totalDaySpan > 0 ? commitmentMinutes / totalDaySpan : 0;
  const isHeavyDay = commitmentRatio >= 0.35 || commitmentMinutes >= 180;

  /** @type {number} */
  let target;
  if (isHoliday) target = 0.88;
  else if (isWeekend(dateKey)) {
    target = availableMinutes <= 180 ? 0.75 : 0.85;
  } else if (isHeavyDay) {
    if (availableMinutes <= 120) target = 0.60;
    else if (availableMinutes >= 240) target = 0.76;
    else if (availableMinutes >= 180) target = 0.72;
    else target = 0.68;
  } else if (isMonday(dateKey)) {
    target = availableMinutes <= 180 ? 0.68 : 0.74;
  } else if (availableMinutes <= 120) {
    target = 0.72;
  } else if (availableMinutes <= 240) {
    target = 0.76 + ((availableMinutes - 120) / 120) * 0.06;
  } else if (availableMinutes <= 480) {
    target = 0.82 + ((availableMinutes - 240) / 240) * 0.03;
  } else {
    target = 0.88;
  }

  const prefs = config.executionIntensity;
  if (prefs) {
    target *= prefs.utilizationPreference * prefs.maxDailyWorkPreference;
    target /= Math.max(0.85, prefs.workloadConservatism);
  }

  const plannedCap = config.utilization?.plannedTarget ?? 0.82;
  const hardCap = config.utilization?.plannedMax ?? 0.92;
  return clamp(Math.min(target, hardCap), 0.55, Math.max(plannedCap, hardCap));
}

/**
 * Hard placement ceiling — slightly above sustainable target to allow backfill.
 *
 * @param {number} utilizationTarget
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} [config]
 * @returns {number}
 */
export function getHardUtilizationCeiling(utilizationTarget, config = DEFAULT_SCHEDULING_CONFIG) {
  return Math.min(config.utilization.plannedMax, utilizationTarget + 0.07);
}

/**
 * Deep-work share of the target workload by day type.
 *
 * @param {Object} params
 * @param {string} params.dateKey
 * @param {number} params.commitmentMinutes
 * @param {number} params.availableMinutes
 * @param {boolean} [params.isHoliday]
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} [params.config]
 * @returns {number} 0–1
 */
export function getDeepWorkShare({
  dateKey,
  commitmentMinutes,
  availableMinutes,
  isHoliday = false,
  config = DEFAULT_SCHEDULING_CONFIG,
}) {
  const shares = config.capacity?.deepWorkShare ?? {};
  const totalDaySpan = availableMinutes + commitmentMinutes;
  const commitmentRatio = totalDaySpan > 0 ? commitmentMinutes / totalDaySpan : 0;
  const isHeavyDay = commitmentRatio >= 0.35 || commitmentMinutes >= 180;

  if (isHoliday) return shares.holiday ?? 0.70;
  if (isWeekend(dateKey)) return shares.weekend ?? 0.55;
  if (isHeavyDay) return shares.heavy ?? 0.45;
  if (isMonday(dateKey)) return shares.monday ?? 0.58;
  return shares.normal ?? 0.65;
}

/**
 * Minutes in windows suitable for deep work (peak-quality slots).
 *
 * @param {Array<{ startMinutes: number, endMinutes: number, qualityScore?: number }>} windows
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} [config]
 * @param {string[]} [peakHourRanges]
 * @returns {number}
 */
export function computePeakDeepWorkMinutes(windows, config = DEFAULT_SCHEDULING_CONFIG, peakHourRanges = []) {
  const deepMinQuality = config.session.kinds.deep?.minSlotQuality ?? 50;
  const peaks = parsePeakRanges(peakHourRanges);

  return windows.reduce((sum, window) => {
    const size = window.endMinutes - window.startMinutes;
    if (size <= 0) return sum;

    const quality = window.qualityScore ?? 0;
    const overlap = peaks.length > 0 ? peakOverlapRatio(window, peaks) : 0;
    const deepEligible = quality >= deepMinQuality || overlap >= 0.5;

    if (!deepEligible) return sum;
    return sum + size;
  }, 0);
}

/**
 * Estimate recovery time a day needs to stay sustainable.
 *
 * @param {Object} params
 * @param {number} params.targetWorkloadMinutes
 * @param {number} params.availableMinutes
 * @param {number} [params.commitmentMinutes]
 * @param {string} params.dateKey
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} [params.config]
 * @returns {number}
 */
export function estimateRecoveryRequirement({
  targetWorkloadMinutes,
  availableMinutes,
  commitmentMinutes = 0,
  dateKey,
  config = DEFAULT_SCHEDULING_CONFIG,
}) {
  if (availableMinutes <= 0 || targetWorkloadMinutes <= 0) return 0;

  const { micro, medium, long } = config.recovery;
  const deepTarget = config.session.kinds.deep?.targetMinutes ?? 90;
  const focusedTarget = config.session.kinds.focused?.targetMinutes ?? 60;

  const avgSession = focusedTarget;
  const expectedSessions = Math.max(1, Math.ceil(targetWorkloadMinutes / avgSession));
  const microAvg = (micro.minMinutes + micro.maxMinutes) / 2;

  let recovery = expectedSessions * microAvg;

  const expectedDeepSessions = Math.floor(targetWorkloadMinutes / (deepTarget * 1.2));
  if (expectedDeepSessions >= medium.afterDeepSessions) {
    recovery += (medium.minMinutes + medium.maxMinutes) / 2;
  }

  if (targetWorkloadMinutes >= long.afterFocusMinutes * 0.85) {
    recovery += long.minMinutes * 0.5;
  }

  if (
    config.lunch.enabled
    && availableMinutes >= config.lunch.minSurroundingWorkMinutes * 2 + config.lunch.minMinutes
  ) {
    recovery += config.lunch.targetMinutes;
  }

  const totalDaySpan = availableMinutes + commitmentMinutes;
  const commitmentRatio = totalDaySpan > 0 ? commitmentMinutes / totalDaySpan : 0;
  if (commitmentRatio >= 0.35 || isMonday(dateKey)) {
    recovery *= 1.12;
  }

  const maxRecovery = Math.floor(availableMinutes * (config.capacity?.maxRecoveryRatio ?? 0.35));
  return Math.min(Math.floor(recovery), maxRecovery);
}

/**
 * Estimate probability of completing the planned workload.
 *
 * @param {Object} params
 * @param {number} params.plannedMinutes
 * @param {number} params.targetWorkloadMinutes
 * @param {number} [params.cognitiveLoad]
 * @param {number} [params.commitmentMinutes]
 * @param {number} [params.availableMinutes]
 * @returns {number} 0–1
 */
export function estimateExecutionProbability({
  plannedMinutes,
  targetWorkloadMinutes,
  cognitiveLoad = 0,
  commitmentMinutes = 0,
  availableMinutes = 0,
}) {
  if (targetWorkloadMinutes <= 0) return plannedMinutes <= 0 ? 1 : 0.5;

  const loadRatio = plannedMinutes / targetWorkloadMinutes;
  const cognitivePenalty = clamp(cognitiveLoad / 120, 0, 0.35);

  const totalSpan = availableMinutes + commitmentMinutes;
  const commitmentPenalty = totalSpan > 0
    ? clamp((commitmentMinutes / totalSpan) * 0.25, 0, 0.25)
    : 0;

  // Sweet spot: 70–95% of target. Under-target is fine; over-target drops sharply.
  let base;
  if (loadRatio <= 0.95) {
    base = 0.88 + loadRatio * 0.08;
  } else if (loadRatio <= 1.05) {
    base = 0.92 - (loadRatio - 0.95) * 0.4;
  } else {
    base = 0.84 - (loadRatio - 1.05) * 0.5;
  }

  return clamp(base - cognitivePenalty - commitmentPenalty, 0.35, 0.98);
}

/**
 * Score how well the day preserves energy for future days.
 *
 * @param {Object} params
 * @param {number} params.plannedMinutes
 * @param {number} params.targetWorkloadMinutes
 * @param {number} params.hardCeilingMinutes
 * @param {string} params.dateKey
 * @param {number} [params.commitmentMinutes]
 * @param {number} [params.availableMinutes]
 * @returns {number} 0–1
 */
export function estimateEnergyPreservation({
  plannedMinutes,
  targetWorkloadMinutes,
  hardCeilingMinutes,
  dateKey,
  commitmentMinutes = 0,
  availableMinutes = 0,
}) {
  if (hardCeilingMinutes <= 0) return 1;

  const ceilingRatio = plannedMinutes / hardCeilingMinutes;
  const targetRatio = targetWorkloadMinutes > 0 ? plannedMinutes / targetWorkloadMinutes : 0;

  let score = 1 - clamp(ceilingRatio - 0.75, 0, 0.4) * 1.5;

  // Planning right at target preserves energy; far under leaves capacity unused.
  if (targetRatio >= 0.85 && targetRatio <= 1.0) {
    score += 0.08;
  } else if (targetRatio > 1.05) {
    score -= (targetRatio - 1.05) * 0.6;
  }

  const totalSpan = availableMinutes + commitmentMinutes;
  if (totalSpan > 0 && commitmentMinutes / totalSpan >= 0.35) {
    score += 0.05;
  }

  if (isMonday(dateKey) && ceilingRatio > 0.9) {
    score -= 0.08;
  }

  return clamp(score, 0, 1);
}

/**
 * @typedef {import('../models/DailyCapacityModel.ts').DailyCapacityModel} DailyCapacityModel
 */

/**
 * @typedef {Object} DailyCapacityProfile
 * @property {number} availableTime
 * @property {number} effectiveAvailableTime
 * @property {number} commitmentMinutes
 * @property {number} sustainableFocusCapacity
 * @property {number} hardCeiling
 * @property {number} remainingCapacity
 * @property {number} utilizationTarget
 * @property {number} plannedMinutes
 * @property {number} cognitiveLoad
 */

/**
 * Compute the full Daily Capacity Model for a day.
 *
 * @param {Object} params
 * @param {string} params.dateKey
 * @param {number} params.availableMinutes
 * @param {number} [params.effectiveAvailableMinutes]
 * @param {number} [params.commitmentMinutes]
 * @param {number} [params.plannedMinutes]
 * @param {number} [params.plannedDeepMinutes]
 * @param {number} [params.plannedAdminMinutes]
 * @param {number} [params.plannedRecoveryMinutes]
 * @param {number} [params.cognitiveLoad]
 * @param {number} [params.peakDeepWorkMinutes]
 * @param {Array<{ startMinutes: number, endMinutes: number, qualityScore?: number }>} [params.windows]
 * @param {string[]} [params.peakHourRanges]
 * @param {boolean} [params.isHoliday]
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} [params.config]
 * @returns {DailyCapacityModel}
 */
export function computeDailyCapacityModel({
  dateKey,
  availableMinutes,
  effectiveAvailableMinutes,
  commitmentMinutes = 0,
  plannedMinutes = 0,
  plannedDeepMinutes = 0,
  plannedAdminMinutes = 0,
  plannedRecoveryMinutes = 0,
  cognitiveLoad = 0,
  peakDeepWorkMinutes,
  windows = [],
  peakHourRanges = [],
  isHoliday = false,
  config = DEFAULT_SCHEDULING_CONFIG,
}) {
  const effectiveAvailable = effectiveAvailableMinutes ?? availableMinutes;
  const capacityBasis = effectiveAvailableMinutes != null
    ? Math.max(effectiveAvailable, Math.floor(availableMinutes * 0.7))
    : availableMinutes;

  const utilizationTarget = getSustainableUtilizationTarget({
    availableMinutes,
    commitmentMinutes,
    dateKey,
    isHoliday,
    config,
  });

  const targetWorkloadMinutes = Math.floor(capacityBasis * utilizationTarget);
  const hardCeilingMinutes = Math.floor(
    availableMinutes * getHardUtilizationCeiling(utilizationTarget, config)
  );

  const recoveryRequirementMinutes = estimateRecoveryRequirement({
    targetWorkloadMinutes,
    availableMinutes,
    commitmentMinutes,
    dateKey,
    config,
  });

  const peakDeep = peakDeepWorkMinutes ?? (
    windows.length > 0
      ? computePeakDeepWorkMinutes(windows, config, peakHourRanges)
      : Math.floor(effectiveAvailable * getDeepWorkShare({
        dateKey,
        commitmentMinutes,
        availableMinutes,
        isHoliday,
        config,
      }))
  );

  const deepShare = getDeepWorkShare({
    dateKey,
    commitmentMinutes,
    availableMinutes,
    isHoliday,
    config,
  });

  const maxDeepFromTarget = Math.floor(targetWorkloadMinutes * deepShare);
  const maxDeepFromSessions = (config.capacity?.maxDeepSessions ?? 3)
    * (config.session.kinds.deep?.maxMinutes ?? 90);

  const deepWorkCapacityMinutes = Math.min(maxDeepFromTarget, peakDeep, maxDeepFromSessions);
  const adminCapacityMinutes = Math.max(0, targetWorkloadMinutes - deepWorkCapacityMinutes);

  const totalSpan = availableMinutes + commitmentMinutes;
  const commitmentLoadRatio = totalSpan > 0 ? commitmentMinutes / totalSpan : 0;

  const remainingTargetMinutes = Math.max(0, targetWorkloadMinutes - plannedMinutes);
  const remainingCeilingMinutes = Math.max(0, hardCeilingMinutes - plannedMinutes);
  const remainingDeepCapacityMinutes = Math.max(0, deepWorkCapacityMinutes - plannedDeepMinutes);
  const remainingAdminCapacityMinutes = Math.max(0, adminCapacityMinutes - plannedAdminMinutes);

  const cognitiveBudget = targetWorkloadMinutes * 1.15;
  const cognitiveRemaining = Math.max(0, cognitiveBudget - cognitiveLoad);
  const timeRemaining = remainingTargetMinutes;
  // Soft cognitive taper — never halve the entire remaining budget (that was
  // treating a sustainability preference as a hard placement cap).
  const cognitiveCap = cognitiveRemaining > 0
    ? timeRemaining
    : Math.max(Math.floor(timeRemaining * 0.85), timeRemaining - 30);
  const remainingCapacity = Math.min(timeRemaining, cognitiveCap);

  const executionProbability = estimateExecutionProbability({
    plannedMinutes,
    targetWorkloadMinutes,
    cognitiveLoad,
    commitmentMinutes,
    availableMinutes,
  });

  const energyPreservationScore = estimateEnergyPreservation({
    plannedMinutes,
    targetWorkloadMinutes,
    hardCeilingMinutes,
    dateKey,
    commitmentMinutes,
    availableMinutes,
  });

  return {
    dateKey,
    availableMinutes,
    effectiveAvailableMinutes: effectiveAvailable,
    commitmentLoadMinutes: commitmentMinutes,
    commitmentLoadRatio,
    deepWorkCapacityMinutes,
    adminCapacityMinutes,
    recoveryRequirementMinutes,
    targetWorkloadMinutes,
    hardCeilingMinutes,
    utilizationTarget,
    peakDeepWorkMinutes: peakDeep,
    currentTaskLoadMinutes: plannedMinutes,
    currentDeepWorkMinutes: plannedDeepMinutes,
    currentAdminMinutes: plannedAdminMinutes,
    currentRecoveryMinutes: plannedRecoveryMinutes,
    cognitiveLoad,
    remainingTargetMinutes,
    remainingCeilingMinutes,
    remainingDeepCapacityMinutes,
    remainingAdminCapacityMinutes,
    remainingCapacity,
    executionProbability,
    energyPreservationScore,
    sustainableFocusCapacity: targetWorkloadMinutes,
    hardCeiling: hardCeilingMinutes,
    effectiveAvailableTime: effectiveAvailable,
    availableTime: availableMinutes,
    commitmentMinutes,
    plannedMinutes,
  };
}

/**
 * Compute full daily capacity profile (legacy shape).
 *
 * @param {Object} params
 * @param {number} params.availableMinutes
 * @param {number} [params.effectiveAvailableMinutes]
 * @param {number} [params.commitmentMinutes]
 * @param {number} [params.plannedMinutes]
 * @param {number} [params.cognitiveLoad]
 * @param {string} params.dateKey
 * @param {boolean} [params.isHoliday]
 * @returns {DailyCapacityProfile}
 */
export function computeDailyCapacityProfile({
  availableMinutes,
  effectiveAvailableMinutes,
  commitmentMinutes = 0,
  plannedMinutes = 0,
  cognitiveLoad = 0,
  dateKey,
  isHoliday = false,
}) {
  const model = computeDailyCapacityModel({
    dateKey,
    availableMinutes,
    effectiveAvailableMinutes,
    commitmentMinutes,
    plannedMinutes,
    cognitiveLoad,
    isHoliday,
  });

  return {
    availableTime: model.availableMinutes,
    effectiveAvailableTime: model.effectiveAvailableMinutes,
    commitmentMinutes: model.commitmentLoadMinutes,
    sustainableFocusCapacity: model.targetWorkloadMinutes,
    hardCeiling: model.hardCeilingMinutes,
    remainingCapacity: model.remainingCapacity,
    utilizationTarget: model.utilizationTarget,
    plannedMinutes: model.currentTaskLoadMinutes,
    cognitiveLoad: model.cognitiveLoad,
  };
}

/**
 * Refresh load fields on an existing model after scheduling progress.
 *
 * @param {DailyCapacityModel} model
 * @param {Object} load
 * @param {number} [load.plannedMinutes]
 * @param {number} [load.plannedDeepMinutes]
 * @param {number} [load.plannedAdminMinutes]
 * @param {number} [load.plannedRecoveryMinutes]
 * @param {number} [load.cognitiveLoad]
 * @returns {DailyCapacityModel}
 */
export function updateDailyCapacityLoad(model, load) {
  const plannedMinutes = load.plannedMinutes ?? model.currentTaskLoadMinutes;
  const plannedDeepMinutes = load.plannedDeepMinutes ?? model.currentDeepWorkMinutes;
  const plannedAdminMinutes = load.plannedAdminMinutes ?? model.currentAdminMinutes;
  const plannedRecoveryMinutes = load.plannedRecoveryMinutes ?? model.currentRecoveryMinutes;
  const cognitiveLoad = load.cognitiveLoad ?? model.cognitiveLoad;

  return computeDailyCapacityModel({
    dateKey: model.dateKey,
    availableMinutes: model.availableMinutes,
    effectiveAvailableMinutes: model.effectiveAvailableMinutes,
    commitmentMinutes: model.commitmentLoadMinutes,
    plannedMinutes,
    plannedDeepMinutes,
    plannedAdminMinutes,
    plannedRecoveryMinutes,
    cognitiveLoad,
    peakDeepWorkMinutes: model.peakDeepWorkMinutes ?? model.deepWorkCapacityMinutes,
    config: DEFAULT_SCHEDULING_CONFIG,
  });
}

/**
 * Legacy wrapper — sustainable focus capacity for a day.
 *
 * @param {number} availableMinutes
 * @param {string} dateKey
 * @param {number} [commitmentMinutes]
 */
export function getDailyCapacityMinutes(availableMinutes, dateKey, commitmentMinutes = 0) {
  return computeDailyCapacityModel({
    availableMinutes,
    commitmentMinutes,
    dateKey,
  }).targetWorkloadMinutes;
}

/**
 * Adaptive recovery between tasks — duration and accumulated focus aware.
 *
 * @param {Object} params
 * @param {number} params.taskDurationMinutes
 * @param {number} params.accumulatedFocusMinutes
 * @param {'low'|'medium'|'high'} [params.lastEnergy]
 * @param {'low'|'medium'|'high'} [params.nextEnergy]
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} [params.config]
 * @returns {number}
 */
export function adaptiveRecoveryBuffer({
  taskDurationMinutes,
  accumulatedFocusMinutes,
  lastEnergy = 'medium',
  nextEnergy = 'medium',
  config = DEFAULT_SCHEDULING_CONFIG,
}) {
  const { micro, medium, long, minEmittedMinutes } = config.recovery;
  const deepTarget = config.session.kinds.deep?.targetMinutes ?? micro.maxMinutes * 6;
  const prefs = config.executionIntensity;
  const scale = prefs?.recoveryPreference ?? 1;

  if (accumulatedFocusMinutes >= long.afterFocusMinutes) {
    return Math.round(long.maxMinutes * scale);
  }
  if (accumulatedFocusMinutes >= medium.afterDeepSessions * deepTarget) {
    return Math.round(medium.maxMinutes * scale);
  }

  const ratio = Math.max(0, Math.min(1, taskDurationMinutes / deepTarget));
  let base = Math.round(minEmittedMinutes + (micro.maxMinutes - minEmittedMinutes) * ratio);
  base = Math.round(base * (prefs?.transitionPreference ?? 1));

  if (lastEnergy === 'high' || nextEnergy === 'high') {
    base = Math.max(base, Math.round(micro.minMinutes * scale));
  }

  return base;
}
