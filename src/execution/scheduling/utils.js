/** @typedef {{ dateKey: string, startMinutes: number, endMinutes: number, qualityScore?: number }} FreeWindow */

/** Canonical clock grid for scheduled task/session starts. */
export const CLOCK_GRANULARITY_MINUTES = 5;

/**
 * @param {number} minutes
 * @param {number} [step=CLOCK_GRANULARITY_MINUTES]
 * @returns {number}
 */
export function ceilToClockGrid(minutes, step = CLOCK_GRANULARITY_MINUTES) {
  const grid = Math.max(1, step);
  return Math.ceil(Number(minutes) / grid) * grid;
}

/**
 * @param {number} minutes
 * @param {number} [step=CLOCK_GRANULARITY_MINUTES]
 * @returns {boolean}
 */
export function isClockAligned(minutes, step = CLOCK_GRANULARITY_MINUTES) {
  const grid = Math.max(1, step);
  return Number(minutes) % grid === 0;
}

/**
 * @param {number} minutes
 * @returns {number}
 */
export function ceilToQuarterHour(minutes) {
  return ceilToClockGrid(minutes, 15);
}

/**
 * Round a duration up onto the scheduling grid.
 *
 * Granularity is a parameter because it has to agree with the session policy: a
 * 25-minute session kind is unusable if durations are forced onto a 15-minute
 * grid, since a 25-minute task would snap to 30 and never fit.
 *
 * @param {number} minutes
 * @param {number} [min=15] Shortest allowed duration
 * @param {number} [granularity=15] Grid to round onto
 * @returns {number}
 */
export function snapDuration(minutes, min = 15, granularity = 15) {
  const step = Math.max(1, granularity);
  const rounded = Math.ceil(Math.max(min, minutes) / step) * step;
  return Math.min(rounded, 240);
}

/**
 * @param {{ startMinutes: number, endMinutes: number }} a
 * @param {{ startMinutes: number, endMinutes: number }} b
 * @returns {boolean}
 */
export function rangesOverlapMinutes(a, b) {
  return a.startMinutes < b.endMinutes && b.startMinutes < a.endMinutes;
}

/**
 * @param {import('../../models/ExecutionBlock.ts').ExecutionBlock[]} blocks
 * @param {import('../../models/ExecutionBlock.ts').ExecutionBlock} candidate
 * @returns {boolean}
 */
export function overlapsAny(blocks, candidate) {
  return blocks.some((b) =>
    b.dateKey === candidate.dateKey &&
    rangesOverlapMinutes(b, candidate)
  );
}

/**
 * @param {string} prefix
 * @param {string} dateKey
 * @param {number} startMinutes
 * @param {string} entityId
 * @returns {string}
 */
export function blockId(prefix, dateKey, startMinutes, entityId) {
  return `v1-${prefix}-${dateKey}-${startMinutes}-${entityId}`;
}

/**
 * Clip a block to `[dayStart, dayEnd]`, returning `null` when it lies outside.
 *
 * Overnight commitments arrive already split at midnight, so a segment may fall
 * entirely outside the working window (e.g. `00:00–08:00` sleep against an
 * `08:00–20:00` day). Clipping keeps such segments from producing phantom
 * windows beyond the end of the day.
 *
 * @param {{ startMinutes: number, endMinutes: number }} block
 * @param {number} dayStart
 * @param {number} dayEnd
 * @returns {{ startMinutes: number, endMinutes: number }|null}
 */
export function clipToDayBounds(block, dayStart, dayEnd) {
  const startMinutes = Math.max(dayStart, Math.min(dayEnd, block.startMinutes));
  const endMinutes = Math.max(dayStart, Math.min(dayEnd, block.endMinutes));
  if (endMinutes <= startMinutes) return null;
  return { startMinutes, endMinutes };
}

/**
 * Carve `[dayStart, dayEnd]` into free windows around blocking blocks.
 *
 * Single source of truth for free-window geometry — used by the scheduler's
 * free-time pass and by explainability so both describe the same windows.
 *
 * @param {string} dateKey
 * @param {Array<{ dateKey: string, startMinutes: number, endMinutes: number }>} blockingBlocks
 * @param {number} dayStart
 * @param {number} dayEnd
 * @param {number} [minWindowMinutes=15]
 * @returns {FreeWindow[]}
 */
export function carveFreeWindows(dateKey, blockingBlocks, dayStart, dayEnd, minWindowMinutes = 15) {
  if (dayEnd <= dayStart) return [];

  const occupied = blockingBlocks
    .filter((b) => b.dateKey === dateKey)
    .map((b) => clipToDayBounds(b, dayStart, dayEnd))
    .filter(Boolean)
    .sort((a, b) => a.startMinutes - b.startMinutes);

  /** @type {FreeWindow[]} */
  const windows = [];
  let cursor = dayStart;

  for (const block of occupied) {
    if (block.startMinutes - cursor >= minWindowMinutes) {
      windows.push({ dateKey, startMinutes: cursor, endMinutes: block.startMinutes });
    }
    cursor = Math.max(cursor, block.endMinutes);
  }

  if (dayEnd - cursor >= minWindowMinutes) {
    windows.push({ dateKey, startMinutes: cursor, endMinutes: dayEnd });
  }

  return windows;
}

/**
 * Total minutes of `blocks` that fall inside `[dayStart, dayEnd]`.
 *
 * @param {Array<{ startMinutes: number, endMinutes: number }>} blocks
 * @param {number} dayStart
 * @param {number} dayEnd
 * @returns {number}
 */
export function clippedMinutes(blocks, dayStart, dayEnd) {
  return blocks.reduce((sum, block) => {
    const clipped = clipToDayBounds(block, dayStart, dayEnd);
    return sum + (clipped ? clipped.endMinutes - clipped.startMinutes : 0);
  }, 0);
}

/**
 * @param {string} planFromDate
 * @param {number} horizonDays
 * @returns {string[]}
 */
export function horizonDateKeys(planFromDate, horizonDays) {
  /** @type {string[]} */
  const keys = [];
  const [y, m, d] = planFromDate.split('-').map(Number);
  const cursor = new Date(y, m - 1, d);
  for (let i = 0; i < horizonDays; i += 1) {
    const year = cursor.getFullYear();
    const month = String(cursor.getMonth() + 1).padStart(2, '0');
    const day = String(cursor.getDate()).padStart(2, '0');
    keys.push(`${year}-${month}-${day}`);
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}
