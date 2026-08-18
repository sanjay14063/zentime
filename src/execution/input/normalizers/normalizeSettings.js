import { timeStringToMinutes } from './helpers.js';
import {
  DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES,
  normalizeMorningActivationBufferMinutes,
} from '../../config/morningActivationBuffer.js';
import { normalizeExecutionIntensity } from '../../config/executionIntensityProfiles.js';

/** @typedef {import('../../models/ExecutionSettings.ts').ExecutionSettings} ExecutionSettings */
/** @typedef {import('../../models/ExecutionPreferences.ts').ExecutionPreferences} ExecutionPreferences */
/** @typedef {import('../../models/ExecutionContext.ts').ExecutionConstraints} ExecutionConstraints */

const DEFAULT_WEEKLY_TARGET_MINUTES = 18 * 60;

/**
 * @param {Record<string, unknown>} [raw]
 * @returns {ExecutionSettings}
 */
export function normalizeExecutionSettings(raw = {}) {
  return {
    weeklyTargetMinutes: Number.isFinite(Number(raw.weeklyTargetMinutes))
      ? Number(raw.weeklyTargetMinutes)
      : DEFAULT_WEEKLY_TARGET_MINUTES,
    workingHoursStart: String(raw.workingHoursStart ?? raw.workStart ?? '08:00'),
    workingHoursEnd: String(raw.workingHoursEnd ?? raw.workEnd ?? '20:00'),
    bufferMinutes: Number.isFinite(Number(raw.bufferMinutes))
      ? Number(raw.bufferMinutes)
      : 10,
    dailyMaxMinutes: Number.isFinite(Number(raw.dailyMaxMinutes))
      ? Number(raw.dailyMaxMinutes)
      : undefined,
    preserveStableBlocks: raw.preserveStableBlocks !== false,
    morningBufferMinutes: raw.enableMorningBuffer === false
      ? 0
      : normalizeMorningActivationBufferMinutes(
        raw.morningBufferMinutes
          ?? raw.morningActivationBufferMinutes
          ?? DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES
      ),
    morningActivationBufferMinutes: raw.enableMorningBuffer === false
      ? 0
      : normalizeMorningActivationBufferMinutes(
        raw.morningActivationBufferMinutes
          ?? raw.morningBufferMinutes
          ?? DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES
      ),
    windDownMinutes: Number.isFinite(Number(raw.windDownMinutes))
      ? Number(raw.windDownMinutes)
      : 60,
    enableMorningBuffer: raw.enableMorningBuffer !== false
      && normalizeMorningActivationBufferMinutes(
        raw.morningBufferMinutes ?? raw.morningActivationBufferMinutes ?? DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES
      ) > 0,
    enableWindDown: raw.enableWindDown !== false,
    executionIntensity: normalizeExecutionIntensity(raw.executionIntensity),
  };
}

/**
 * @param {Record<string, unknown>} [raw]
 * @param {string} timezone
 * @returns {ExecutionPreferences}
 */
export function normalizeExecutionPreferences(raw = {}, timezone = 'UTC') {
  const peakHourRanges = Array.isArray(raw.peakHourRanges)
    ? raw.peakHourRanges.map(String)
    : Array.isArray(raw.peakHours)
      ? raw.peakHours.map(String)
      : ['09:00-12:00'];

  const energy = String(raw.energyLevel ?? raw.energy ?? 'medium').toLowerCase();

  const energyProfiles = Array.isArray(raw.energyProfiles)
    ? raw.energyProfiles.map((profile) => {
      const row = /** @type {Record<string, unknown>} */ (profile);
      const avg = String(row.averageEnergy ?? 'medium').toLowerCase();
      return {
        dayOfWeek: String(row.dayOfWeek ?? '').toLowerCase(),
        startTime: String(row.startTime ?? '09:00'),
        endTime: String(row.endTime ?? '12:00'),
        averageEnergy: avg === 'low' || avg === 'high' ? avg : 'medium',
        sampleSize: Number(row.sampleSize ?? 0),
      };
    }).filter((profile) => profile.dayOfWeek)
    : [];

  const executionWindowProfiles = Array.isArray(raw.executionWindowProfiles)
    ? raw.executionWindowProfiles.map((profile) => {
      const row = /** @type {Record<string, unknown>} */ (profile);
      return {
        dayOfWeek: String(row.dayOfWeek ?? '').toLowerCase(),
        startTime: String(row.startTime ?? '09:00'),
        endTime: String(row.endTime ?? '12:00'),
        completionRate: Number(row.completionRate ?? 0),
        slipRate: Number(row.slipRate ?? 0),
        durationAccuracy: Number(row.durationAccuracy ?? 0),
        performanceScore: Number(row.performanceScore ?? 0),
        sampleSize: Number(row.sampleSize ?? 0),
      };
    }).filter((profile) => profile.dayOfWeek)
    : [];

  return {
    timezone,
    locale: raw.locale ? String(raw.locale) : undefined,
    timeFormat: raw.timeFormat === '24h' ? '24h' : '12h',
    peakHourRanges,
    energyLevel: energy === 'low' || energy === 'high' ? energy : 'medium',
    energyProfiles,
    executionWindowProfiles,
  };
}

/**
 * @param {ExecutionSettings} settings
 * @param {ExecutionPreferences} preferences
 * @returns {ExecutionConstraints}
 */
export function settingsToConstraints(settings, preferences) {
  const startMinutes = timeStringToMinutes(settings.workingHoursStart);
  const endMinutes = timeStringToMinutes(settings.workingHoursEnd);

  return {
    weeklyTargetMinutes: settings.weeklyTargetMinutes,
    dailyMaxMinutes: settings.dailyMaxMinutes,
    bufferMinutes: settings.bufferMinutes,
    workingHours: {
      startMinutes,
      endMinutes,
    },
    peakHourRanges: preferences.peakHourRanges,
    preserveStableBlocks: settings.preserveStableBlocks,
  };
}
