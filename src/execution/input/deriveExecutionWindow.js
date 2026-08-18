import { minutesToTimeString } from '../utils/time.js';
import {
  DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES,
  MORNING_ROUTINE_BLOCK_TITLE,
  normalizeMorningActivationBufferMinutes,
} from '../config/morningActivationBuffer.js';

/** @typedef {import('../models/Commitment.ts').Commitment} Commitment */
/** @typedef {import('../models/ExecutionSettings.ts').ExecutionSettings} ExecutionSettings */
/** @typedef {import('../models/ExecutionWindow.ts').ExecutionWindow} ExecutionWindow */

/**
 * @param {Commitment} commitment
 * @returns {boolean}
 */
export function isSleepCommitment(commitment) {
  const category = String(commitment.category ?? '').toLowerCase();
  const title = String(commitment.title ?? '').trim().toLowerCase();
  return category === 'sleep' || title === 'sleep';
}

/**
 * Derive execution window for one calendar day from sleep segments.
 *
 * @param {Commitment[]} commitments All commitments in the horizon
 * @param {string} dateKey
 * @param {ExecutionSettings} settings
 * @returns {ExecutionWindow | null} null when no sleep anchor applies
 */
export function deriveExecutionWindowForDay(commitments, dateKey, settings) {
  const daySleep = commitments.filter(
    (commitment) => commitment.dateKey === dateKey && isSleepCommitment(commitment)
  );

  if (daySleep.length === 0) return null;

  /** @type {number | null} */
  let wakeTime = null;
  /** @type {number | null} */
  let sleepStart = null;

  for (const segment of daySleep) {
    if (segment.continuedFromPreviousDay || segment.startMinutes === 0) {
      wakeTime = segment.endMinutes;
    }
    if (segment.continuesNextDay || segment.endMinutes >= 1440) {
      sleepStart = segment.startMinutes;
    }
  }

  if (wakeTime == null && sleepStart == null) return null;

  const fallbackStart = wakeTime ?? 0;
  const fallbackEnd = sleepStart ?? 1440;
  const resolvedWake = wakeTime ?? fallbackStart;
  const resolvedSleepStart = sleepStart ?? fallbackEnd;

  const morningBufferMinutes = settings.enableMorningBuffer === false
    ? 0
    : normalizeMorningActivationBufferMinutes(
      settings.morningBufferMinutes
        ?? settings.morningActivationBufferMinutes
        ?? DEFAULT_MORNING_ACTIVATION_BUFFER_MINUTES
    );
  const windDownMinutes = Number.isFinite(Number(settings.windDownMinutes))
    ? Number(settings.windDownMinutes)
    : 60;

  const windDownEnabled = settings.enableWindDown !== false;

  const morningBufferEnd = morningBufferMinutes > 0
    ? Math.min(resolvedSleepStart, resolvedWake + morningBufferMinutes)
    : resolvedWake;

  const windDownStart = windDownEnabled
    ? Math.max(resolvedWake, resolvedSleepStart - windDownMinutes)
    : resolvedSleepStart;

  const executionStarts = Math.max(morningBufferEnd, resolvedWake);

  // Timetable shows wake through the evening sleep segment (wind-down + sleep visible).
  let visibleEnd = resolvedSleepStart;
  for (const segment of daySleep) {
    if (segment.continuesNextDay || segment.endMinutes >= 1440) {
      visibleEnd = Math.max(visibleEnd, segment.endMinutes);
    }
  }

  return {
    dateKey,
    wakeTime: resolvedWake,
    morningActivationBufferMinutes: morningBufferMinutes,
    morningBufferEnd,
    executionStarts,
    windDownStart,
    sleepStart: resolvedSleepStart,
    visibleStart: resolvedWake,
    visibleEnd,
    hasSleep: true,
  };
}

/**
 * @param {Commitment[]} commitments
 * @param {string[]} dateKeys
 * @param {ExecutionSettings} settings
 * @returns {Map<string, ExecutionWindow>}
 */
export function deriveExecutionWindowsByDay(commitments, dateKeys, settings) {
  /** @type {Map<string, ExecutionWindow>} */
  const map = new Map();

  for (const dateKey of dateKeys) {
    const window = deriveExecutionWindowForDay(commitments, dateKey, settings);
    if (window) map.set(dateKey, window);
  }

  return map;
}

/**
 * Synthetic hard commitments for morning buffer and wind-down regions.
 *
 * @param {ExecutionWindow} window
 * @returns {Commitment[]}
 */
export function buildBufferCommitments(window) {
  /** @type {Commitment[]} */
  const buffers = [];

  if (window.wakeTime < window.morningBufferEnd) {
    buffers.push({
      id: `morning-buffer-${window.dateKey}`,
      title: MORNING_ROUTINE_BLOCK_TITLE,
      dateKey: window.dateKey,
      startMinutes: window.wakeTime,
      endMinutes: window.morningBufferEnd,
      isHard: true,
      category: 'morning_buffer',
    });
  }

  if (window.windDownStart < window.sleepStart) {
    buffers.push({
      id: `wind-down-${window.dateKey}`,
      title: 'Wind-down',
      dateKey: window.dateKey,
      startMinutes: window.windDownStart,
      endMinutes: window.sleepStart,
      isHard: true,
      category: 'wind_down',
    });
  }

  return buffers;
}

/**
 * Serialize an execution window for debug UI.
 *
 * @param {ExecutionWindow} window
 * @returns {Record<string, string>}
 */
export function formatExecutionWindowDebug(window) {
  const nextWake = window.wakeTime;
  const hasMorningBuffer = window.morningBufferEnd > window.wakeTime;
  return {
    wake: minutesToTimeString(window.wakeTime),
    morningBuffer: hasMorningBuffer
      ? `${minutesToTimeString(window.wakeTime)}–${minutesToTimeString(window.morningBufferEnd)}`
      : 'None',
    executionStarts: minutesToTimeString(window.executionStarts),
    windDown: `${minutesToTimeString(window.windDownStart)}–${minutesToTimeString(window.sleepStart)}`,
    sleep: `${minutesToTimeString(window.sleepStart)}–${minutesToTimeString(nextWake)}`,
  };
}

/**
 * @param {Map<string, ExecutionWindow> | Record<string, ExecutionWindow> | null | undefined} windowsByDay
 * @returns {ExecutionWindow[]}
 */
export function listExecutionWindows(windowsByDay) {
  if (!windowsByDay) return [];
  if (windowsByDay instanceof Map) return [...windowsByDay.values()];
  if (typeof windowsByDay === 'object') return Object.values(windowsByDay);
  return [];
}

/**
 * @param {Map<string, ExecutionWindow> | Record<string, ExecutionWindow> | null | undefined} windowsByDay
 * @param {string} dateKey
 * @returns {ExecutionWindow | null}
 */
export function getExecutionWindowForDay(windowsByDay, dateKey) {
  if (!windowsByDay) return null;
  if (windowsByDay instanceof Map) return windowsByDay.get(dateKey) ?? null;
  if (typeof windowsByDay === 'object') return windowsByDay[dateKey] ?? null;
  return null;
}

/**
 * Aggregate visible range across days for calendar rendering.
 *
 * @param {Map<string, ExecutionWindow> | Record<string, ExecutionWindow> | null | undefined} windowsByDay
 * @returns {{ startMinutes: number, endMinutes: number } | null}
 */
export function aggregateVisibleExecutionRange(windowsByDay) {
  const windows = listExecutionWindows(windowsByDay);
  if (windows.length === 0) return null;

  let startMinutes = Infinity;
  let endMinutes = -Infinity;

  for (const window of windows) {
    startMinutes = Math.min(startMinutes, window.visibleStart);
    endMinutes = Math.max(endMinutes, window.visibleEnd);
  }

  if (!Number.isFinite(startMinutes) || !Number.isFinite(endMinutes) || endMinutes <= startMinutes) {
    return null;
  }

  return { startMinutes, endMinutes };
}
