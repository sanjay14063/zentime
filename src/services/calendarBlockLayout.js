/**
 * Calendar block layout — strict time → pixel geometry.
 *
 * Height is always (end − start) × pixels-per-minute. Never use duration
 * fields, task types, or heuristics for sizing.
 */

/** One minute equals this many pixels everywhere in the week grid. */
export const CALENDAR_MINUTE_HEIGHT_PX = 1;

/** @typedef {{ start: number, end: number, duration: number, top: number, height: number, valid: boolean }} BlockGeometry */

/**
 * @param {Record<string, unknown>} block
 * @returns {{ start: number, end: number }}
 */
export function getBlockTimes(block) {
  const start = Number(block.startMinutes ?? block.startTime);
  const end = Number(block.endMinutes ?? block.endTime);
  return { start, end };
}

/**
 * Validate block times before rendering.
 *
 * @param {Record<string, unknown>} block
 * @returns {string[]} Error messages (empty when valid)
 */
export function validateBlockTimes(block) {
  const { start, end } = getBlockTimes(block);
  const label = block.id ?? block.name ?? block.title ?? 'unknown';
  /** @type {string[]} */
  const errors = [];

  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    errors.push(`[calendar] Block "${label}": invalid start/end (${start}–${end})`);
    return errors;
  }

  if (end <= start) {
    errors.push(`[calendar] Block "${label}": end must be > start (${start}–${end})`);
  }

  const span = end - start;
  if (block.duration != null && Number.isFinite(Number(block.duration))) {
    const recorded = Number(block.duration);
    if (recorded !== span) {
      errors.push(
        `[calendar] Block "${label}": duration field (${recorded}) !== end−start (${span})`
      );
    }
  }

  return errors;
}

/**
 * Compute render geometry from start/end only.
 *
 * @param {Record<string, unknown>} block
 * @param {number} timeStart Minutes at top of grid
 * @param {number} timeEnd Minutes at bottom of grid (exclusive)
 * @param {number} [minuteHeightPx]
 * @returns {BlockGeometry|null} null when block is entirely outside the grid
 */
export function computeBlockGeometry(
  block,
  timeStart,
  timeEnd,
  minuteHeightPx = CALENDAR_MINUTE_HEIGHT_PX
) {
  const { start, end } = getBlockTimes(block);

  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return null;
  }

  if (end <= timeStart || start >= timeEnd) {
    return null;
  }

  const visibleStart = Math.max(timeStart, start);
  const visibleEnd = Math.min(timeEnd, end);
  const duration = end - start;
  const visibleDuration = visibleEnd - visibleStart;

  if (visibleDuration <= 0) {
    return null;
  }

  const top = (visibleStart - timeStart) * minuteHeightPx;
  const height = visibleDuration * minuteHeightPx;

  return {
    start,
    end,
    duration,
    top,
    height,
    valid: true,
  };
}

/**
 * Human-readable span for card secondary text.
 *
 * @param {number} minutes
 * @returns {string}
 */
export function formatBlockDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rem = total % 60;
  if (rem === 0) return `${hours}h`;
  return `${hours}h ${rem}m`;
}

/**
 * Duration from the block's actual start/end, never a stored duration field.
 *
 * @param {Record<string, unknown>|null|undefined} block
 * @returns {number}
 */
export function blockDurationMinutes(block) {
  if (!block) return 0;
  const { start, end } = getBlockTimes(block);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, end - start);
}

/**
 * Size tier from rendered pixel height (which comes from time span).
 *
 * @param {number} heightPx
 * @returns {'micro'|'compact'|'medium'|'normal'}
 */
export function blockSizeTier(heightPx) {
  if (heightPx < 18) return 'micro';
  if (heightPx < 32) return 'compact';
  if (heightPx < 52) return 'medium';
  return 'normal';
}

/**
 * @param {Record<string, unknown>} block
 * @returns {boolean}
 */
export function isRecoveryBlock(block) {
  return block.type === 'recovery'
    || block.sourceType === 'recovery'
    || block.sourceType === 'lunch'
    || block.layer === 'recovery';
}

/**
 * Assert and log block geometry in development.
 *
 * @param {Record<number, Record<string, unknown>[]>} blocksByDay
 * @param {{ timeStart: number, timeEnd: number, minuteHeightPx?: number }} grid
 */
export function auditCalendarBlocks(blocksByDay, grid) {
  if (!import.meta.env?.DEV) return;

  const minuteHeightPx = grid.minuteHeightPx ?? CALENDAR_MINUTE_HEIGHT_PX;

  Object.entries(blocksByDay ?? {}).forEach(([day, blocks]) => {
    /** @type {Array<{ id: string, start: number, end: number, top: number, height: number }>} */
    const rendered = [];

    for (const block of blocks ?? []) {
      for (const message of validateBlockTimes(block)) {
        console.error(message, block);
      }

      const geometry = computeBlockGeometry(block, grid.timeStart, grid.timeEnd, minuteHeightPx);
      if (!geometry) continue;

      const entry = {
        id: String(block.id ?? block.name ?? '?'),
        start: geometry.start,
        end: geometry.end,
        top: geometry.top,
        height: geometry.height,
      };

      console.debug('[calendar-block]', { day, ...entry });
      rendered.push(entry);
    }

    rendered.sort((a, b) => a.top - b.top);

    for (let i = 0; i < rendered.length; i += 1) {
      for (let j = i + 1; j < rendered.length; j += 1) {
        const a = rendered[i];
        const b = rendered[j];
        const timeOverlap = a.start < b.end && a.end > b.start;
        const visualOverlap = a.top + a.height > b.top + 0.5
          && b.top + b.height > a.top + 0.5;

        if (!timeOverlap && visualOverlap) {
          console.error('[calendar] Visual overlap without time overlap — renderer bug', {
            day,
            a,
            b,
          });
        }

        if (timeOverlap) {
          console.warn('[calendar] Time overlap (columns should separate)', { day, a, b });
        }
      }
    }
  });
}
