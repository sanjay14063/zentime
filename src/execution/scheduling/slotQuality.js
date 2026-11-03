/**
 * Slot Quality — rank free windows by energy value.
 *
 * Phase 1: user peak preferences + time-of-day heuristics.
 * Phase 2: blend learned energy profiles when sample size is sufficient.
 * Phase 3: blend execution window performance (completion, slip, duration accuracy).
 *
 * @module scheduling/slotQuality
 */

import { getDayOfWeek } from './dailyCapacity.js';
import { CLOCK_GRANULARITY_MINUTES, ceilToClockGrid, isClockAligned } from './utils.js';

/** @typedef {{ dateKey?: string, startMinutes: number, endMinutes: number, qualityScore?: number }} ScoredWindow */

/** @typedef {{ dayOfWeek: string, startTime: string, endTime: string, averageEnergy: 'low'|'medium'|'high', sampleSize: number }} EnergyProfile */

/** @typedef {{ dayOfWeek: string, startTime: string, endTime: string, completionRate: number, slipRate: number, durationAccuracy: number, performanceScore: number, sampleSize: number }} ExecutionWindowProfile */

/** @typedef {Object} SlotQualityOptions
 * @property {string[]} [peakHourRanges] e.g. ['09:00-12:00', '14:00-17:00']
 * @property {number} [workingHoursEnd] minutes since midnight
 * @property {string} [dateKey]
 * @property {EnergyProfile[]} [energyProfiles]
 * @property {ExecutionWindowProfile[]} [executionWindowProfiles]
 */

/** Minimum check-ins before energy profile data influences slot quality. */
export const MIN_ENERGY_PROFILE_SAMPLES = 5;

/** Minimum execution attempts before completion history influences slot quality. */
export const MIN_EXECUTION_WINDOW_SAMPLES = 5;

/** Weight for preference vs learned profile when both exist. */
export const PREFERENCE_QUALITY_WEIGHT = 0.6;
export const HISTORICAL_QUALITY_WEIGHT = 0.4;

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * @param {string} timeStr e.g. '9:00' or '14:30'
 * @returns {number|null}
 */
function parseClockToMinutes(timeStr) {
  const [h, m = '0'] = String(timeStr).split(':');
  const hours = Number(h);
  const mins = Number(m);
  if (!Number.isFinite(hours) || !Number.isFinite(mins)) return null;
  return hours * 60 + mins;
}

/**
 * Map learned average energy to a 0–100 quality score.
 *
 * @param {'low'|'medium'|'high'} averageEnergy
 * @returns {number}
 */
export function historicalEnergyToQuality(averageEnergy) {
  if (averageEnergy === 'high') return 90;
  if (averageEnergy === 'low') return 38;
  return 62;
}

/**
 * Historical quality from energy profiles for a window midpoint.
 *
 * @param {{ startMinutes: number, endMinutes: number }} window
 * @param {string} [dateKey]
 * @param {EnergyProfile[]} [energyProfiles]
 * @returns {number|null} null when no reliable profile exists
 */
export function historicalQualityFromProfiles(window, dateKey, energyProfiles = []) {
  if (!dateKey || energyProfiles.length === 0) return null;

  const dayOfWeek = DAY_NAMES[getDayOfWeek(dateKey)];
  const mid = (window.startMinutes + window.endMinutes) / 2;

  const match = energyProfiles.find((profile) => {
    if (profile.dayOfWeek !== dayOfWeek) return false;
    if (profile.sampleSize < MIN_ENERGY_PROFILE_SAMPLES) return false;

    const start = parseClockToMinutes(profile.startTime);
    const end = parseClockToMinutes(profile.endTime);
    if (start == null || end == null) return false;

    return mid >= start && mid < end;
  });

  if (!match) return null;
  return historicalEnergyToQuality(match.averageEnergy);
}

/**
 * Historical quality from execution window performance profiles.
 *
 * @param {{ startMinutes: number, endMinutes: number }} window
 * @param {string} [dateKey]
 * @param {ExecutionWindowProfile[]} [executionWindowProfiles]
 * @returns {number|null}
 */
export function historicalQualityFromExecutionProfiles(window, dateKey, executionWindowProfiles = []) {
  if (!dateKey || executionWindowProfiles.length === 0) return null;

  const dayOfWeek = DAY_NAMES[getDayOfWeek(dateKey)];
  const mid = (window.startMinutes + window.endMinutes) / 2;

  const match = executionWindowProfiles.find((profile) => {
    if (profile.dayOfWeek !== dayOfWeek) return false;
    if (profile.sampleSize < MIN_EXECUTION_WINDOW_SAMPLES) return false;

    const start = parseClockToMinutes(profile.startTime);
    const end = parseClockToMinutes(profile.endTime);
    if (start == null || end == null) return false;

    return mid >= start && mid < end;
  });

  if (!match) return null;
  return clamp(Number(match.performanceScore ?? 0), 0, 100);
}

/**
 * Combine check-in and execution-history signals into one historical score.
 *
 * @param {number|null} checkInQuality
 * @param {number|null} executionQuality
 * @returns {number|null}
 */
export function blendHistoricalQuality(checkInQuality, executionQuality) {
  if (executionQuality != null && checkInQuality != null) {
    return clamp(Math.round(executionQuality * 0.65 + checkInQuality * 0.35), 0, 100);
  }
  return executionQuality ?? checkInQuality ?? null;
}

/**
 * @param {string} range e.g. '09:00-12:00'
 * @returns {{ startMinutes: number, endMinutes: number } | null}
 */
export function parsePeakRange(range) {
  const parts = String(range).split('-');
  if (parts.length !== 2) return null;

  const parseTime = (str) => {
    const [h, m = '0'] = str.trim().split(':');
    const hours = Number(h);
    const mins = Number(m);
    if (!Number.isFinite(hours) || !Number.isFinite(mins)) return null;
    return hours * 60 + mins;
  };

  const startMinutes = parseTime(parts[0]);
  const endMinutes = parseTime(parts[1]);
  if (startMinutes == null || endMinutes == null || endMinutes <= startMinutes) return null;

  return { startMinutes, endMinutes };
}

/**
 * @param {string[]} peakHourRanges
 * @returns {Array<{ startMinutes: number, endMinutes: number }>}
 */
export function parsePeakRanges(peakHourRanges = []) {
  return peakHourRanges
    .map(parsePeakRange)
    .filter((r) => r != null);
}

/**
 * Fraction of a window (0–1) overlapping peak ranges.
 *
 * @param {{ startMinutes: number, endMinutes: number }} window
 * @param {Array<{ startMinutes: number, endMinutes: number }>} peaks
 */
export function peakOverlapRatio(window, peaks) {
  const size = window.endMinutes - window.startMinutes;
  if (size <= 0 || peaks.length === 0) return 0;

  let overlap = 0;
  for (const peak of peaks) {
    const start = Math.max(window.startMinutes, peak.startMinutes);
    const end = Math.min(window.endMinutes, peak.endMinutes);
    if (end > start) overlap += end - start;
  }

  return Math.min(1, overlap / size);
}

/**
 * Base quality from clock time (independent of user prefs).
 *
 * This is a weak prior used only when nothing better is known; peak hours and
 * learned profiles carry the real signal. Late morning is the generic optimum,
 * with an early-afternoon dip. Mid-afternoon used to outscore every morning
 * band (84 vs 76/80), which on its own made 14:00–17:00 look "best" and pushed
 * first sessions hours past the start of the day. It now sits just below early
 * morning so the prior never outweighs the first-session delay penalty.
 *
 * @param {number} startMinutes
 * @param {number} endMinutes
 * @returns {number} 0–100
 */
export function baseTimeOfDayQuality(startMinutes, endMinutes) {
  const mid = (startMinutes + endMinutes) / 2;

  if (mid < 420) return 52;
  if (mid < 600) return 78;
  if (mid < 720) return 82;
  if (mid < 840) return 72;
  if (mid < 1020) return 76;
  if (mid < 1140) return 66;
  if (mid < 1260) return 48;
  return 32;
}

/**
 * Quality score for a free window (0–100). Higher = better focus opportunity.
 *
 * @param {{ startMinutes: number, endMinutes: number, dateKey?: string }} window
 * @param {SlotQualityOptions} [options]
 * @returns {number}
 */
export function scoreSlotQuality(window, options = {}) {
  const size = window.endMinutes - window.startMinutes;
  if (size <= 0) return 0;

  const peaks = parsePeakRanges(options.peakHourRanges ?? []);
  let quality = baseTimeOfDayQuality(window.startMinutes, window.endMinutes);

  const overlap = peakOverlapRatio(window, peaks);
  if (overlap > 0) {
    quality += overlap * 22;
    if (overlap >= 0.75) quality += 8;
  } else if (peaks.length > 0) {
    quality -= 8;
  }

  const workingEnd = options.workingHoursEnd ?? 1200;
  const mid = (window.startMinutes + window.endMinutes) / 2;
  if (mid >= workingEnd - 45) quality -= 12;
  if (mid >= 1260) quality = Math.min(quality, 38);

  if (size < 30) quality -= 6;
  else if (size >= 90) quality += 4;

  if (options.dateKey && isWeekendLowQualityWindow(options.dateKey, mid)) {
    quality -= 4;
  }

  const preferenceQuality = clamp(Math.round(quality), 0, 100);
  const checkInHistorical = historicalQualityFromProfiles(
    window,
    options.dateKey,
    options.energyProfiles
  );
  const executionHistorical = historicalQualityFromExecutionProfiles(
    window,
    options.dateKey,
    options.executionWindowProfiles
  );
  const historical = blendHistoricalQuality(checkInHistorical, executionHistorical);

  if (historical != null) {
    return clamp(
      Math.round(
        preferenceQuality * PREFERENCE_QUALITY_WEIGHT
          + historical * HISTORICAL_QUALITY_WEIGHT
      ),
      0,
      100
    );
  }

  return preferenceQuality;
}

/**
 * @param {string} dateKey
 * @param {number} midMinutes
 */
function isWeekendLowQualityWindow(dateKey, midMinutes) {
  const dow = getDayOfWeek(dateKey);
  if (dow !== 0 && dow !== 6) return false;
  return midMinutes < 540 || midMinutes >= 1140;
}

/**
 * Convert quality score to capacity weight (0.35–1.0).
 *
 * @param {number} qualityScore 0–100
 * @returns {number}
 */
export function qualityToCapacityFactor(qualityScore) {
  return 0.35 + (clamp(qualityScore, 0, 100) / 100) * 0.65;
}

/**
 * Effective minutes contributed by a window toward sustainable capacity.
 *
 * @param {{ startMinutes: number, endMinutes: number, dateKey?: string, qualityScore?: number }} window
 * @param {SlotQualityOptions} [options]
 * @returns {number}
 */
export function effectiveWindowMinutes(window, options = {}) {
  const raw = window.endMinutes - window.startMinutes;
  const quality = window.qualityScore ?? scoreSlotQuality(window, options);
  return Math.floor(raw * qualityToCapacityFactor(quality));
}

/**
 * @param {Array<{ startMinutes: number, endMinutes: number, dateKey?: string }>} windows
 * @param {SlotQualityOptions} [options]
 * @returns {ScoredWindow[]}
 */
export function annotateWindowsWithQuality(windows, options = {}) {
  return windows.map((window) => ({
    ...window,
    qualityScore: scoreSlotQuality(window, options),
  }));
}

/**
 * Sum of quality-weighted minutes across windows.
 *
 * @param {Array<{ startMinutes: number, endMinutes: number, dateKey?: string, qualityScore?: number }>} windows
 * @param {SlotQualityOptions} [options]
 * @returns {number}
 */
export function computeEffectiveAvailableMinutes(windows, options = {}) {
  return windows.reduce(
    (sum, window) => sum + effectiveWindowMinutes(window, options),
    0
  );
}

/**
 * How well a task's energy level matches a slot's quality (0–100).
 *
 * High-energy tasks → prefer high-quality slots.
 * Low-energy tasks → indifferent below peak quality, mildly discouraged from
 * peak slots (preserve peak time). The fit used to keep rising as quality fell,
 * so the weakest slot of the day (late evening) was the "best" home for a
 * low-energy task, pushing light work unnecessarily late.
 *
 * @param {'low'|'medium'|'high'} taskEnergy
 * @param {number} slotQuality 0–100
 * @returns {number}
 */
export function scoreTaskEnergyFit(taskEnergy, slotQuality) {
  const slotNorm = slotQuality / 100;

  if (taskEnergy === 'high') {
    return clamp(20 + slotNorm * 80, 0, 100);
  }
  if (taskEnergy === 'low') {
    return clamp(slotQuality <= 70 ? 75 : 75 - (slotQuality - 70), 0, 100);
  }
  return clamp(45 + (slotNorm - 0.5) * 50, 0, 100);
}

/**
 * Combined window placement score: spread + energy-aware slot fit.
 *
 * @param {Object} params
 * @param {number} params.windowIndex
 * @param {number} params.windowSize
 * @param {number} params.windowPlannedMinutes
 * @param {number} params.duration
 * @param {number} params.totalWindows
 * @param {number} params.tasksInDay
 * @param {number} params.startMinutes
 * @param {number} params.endMinutes
 * @param {'low'|'medium'|'high'} params.segmentEnergy
 * @param {number} [params.slotQuality]
 * @param {number} [params.spreadScore]
 */
export function scoreEnergyAwareWindowPlacement(params) {
  const slotQuality = params.slotQuality ?? scoreSlotQuality({
    startMinutes: params.startMinutes,
    endMinutes: params.endMinutes,
  });

  const energyFit = scoreTaskEnergyFit(params.segmentEnergy, slotQuality);
  const spread = params.spreadScore ?? 50;

  return spread * 0.4 + energyFit * 0.6;
}

/**
 * All grid-aligned starts where a block of `duration` minutes fits.
 *
 * @param {{ startMinutes: number, endMinutes: number }} window
 * @param {number} duration
 * @param {string[]} [peakHourRanges]
 * @param {number} [stepMinutes=15]
 * @returns {number[]}
 */
export function candidateStartsInWindow(window, duration, peakHourRanges = [], stepMinutes = CLOCK_GRANULARITY_MINUTES) {
  const step = Math.max(CLOCK_GRANULARITY_MINUTES, stepMinutes);
  const earliest = ceilToClockGrid(window.startMinutes, step);
  const latest = window.endMinutes - duration;
  if (latest < earliest) return [];

  /** @type {Set<number>} */
  const starts = new Set();

  for (let start = earliest; start <= latest; start += step) {
    starts.add(start);
  }

  const peaks = parsePeakRanges(peakHourRanges);
  for (const peak of peaks) {
    const aligned = ceilToClockGrid(Math.max(window.startMinutes, peak.startMinutes), step);
    if (aligned + duration <= window.endMinutes && aligned >= earliest) {
      starts.add(aligned);
    }
    const peakEnd = isClockAligned(peak.endMinutes, step)
      ? peak.endMinutes
      : ceilToClockGrid(peak.endMinutes, step);
    if (peakEnd + duration <= window.endMinutes && peakEnd >= earliest) {
      starts.add(peakEnd);
    }
  }

  return [...starts].sort((a, b) => a - b);
}

/**
 * @param {number} slotQuality
 * @returns {string}
 */
export function describeSlotQuality(slotQuality) {
  if (slotQuality >= 85) return 'peak focus window';
  if (slotQuality >= 70) return 'good focus window';
  if (slotQuality >= 55) return 'usable work window';
  if (slotQuality >= 40) return 'lower-energy window';
  return 'low-quality window';
}

/**
 * Penalty signal for task–window energy mismatch (0–100, higher = worse).
 *
 * @param {'low'|'medium'|'high'} taskEnergy
 * @param {number} slotQuality 0–100
 * @returns {number}
 */
export function scoreEnergyMisalignment(taskEnergy, slotQuality) {
  const fit = scoreTaskEnergyFit(taskEnergy, slotQuality);
  return clamp(100 - fit, 0, 100);
}

/**
 * @param {'low'|'medium'|'high'} taskEnergy
 * @param {number} slotQuality
 * @returns {boolean}
 */
export function isPeakAlignedPlacement(taskEnergy, slotQuality) {
  if (taskEnergy === 'high') return slotQuality >= 75;
  if (taskEnergy === 'low') return slotQuality < 65;
  return slotQuality >= 60 && slotQuality <= 85;
}
