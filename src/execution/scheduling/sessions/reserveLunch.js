/**
 * Preserve a midday meal break when the day naturally allows one.
 *
 * Deliberately conservative — it only carves time out when the day's workload
 * would otherwise be forced straight through the midday band. On a lighter day
 * the band is left alone: sessions have room to settle either side of it, so
 * midday stays free without the scheduler reserving anything.
 *
 * Days that already contain a commitment over lunch, or that have no window
 * spanning the band, are untouched.
 *
 * @module scheduling/sessions/reserveLunch
 */

import { ExecutionBlockType } from '../../models/ExecutionBlock.ts';
import { blockId } from '../utils.js';

/** @typedef {import('../utils.js').FreeWindow} FreeWindow */
/** @typedef {import('../../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../../config/schedulingConfig.js').SchedulingConfig} SchedulingConfig */

/**
 * @param {{ startMinutes: number, endMinutes: number }} a
 * @param {{ startMinutes: number, endMinutes: number }} b
 * @returns {number}
 */
function overlapMinutes(a, b) {
  return Math.max(0, Math.min(a.endMinutes, b.endMinutes) - Math.max(a.startMinutes, b.startMinutes));
}

/**
 * @param {Object} params
 * @param {FreeWindow[]} params.windows
 * @param {ExecutionBlock[]} params.commitmentBlocks
 * @param {SchedulingConfig} params.config
 * @param {string} params.dateKey
 * @param {number} params.demandMinutes Work waiting to be placed on this day
 * @returns {{ windows: FreeWindow[], block: ExecutionBlock }|null}
 */
export function reserveLunch({ windows, commitmentBlocks, config, dateKey, demandMinutes }) {
  const { lunch } = config;
  if (!lunch.enabled) return null;

  const band = { startMinutes: lunch.earliestMinutes, endMinutes: lunch.latestMinutes };

  // An existing commitment over the band already serves as the midday break.
  const commitmentCovers = commitmentBlocks.some((block) =>
    block.dateKey === dateKey && overlapMinutes(block, band) >= lunch.minMinutes
  );
  if (commitmentCovers) return null;

  // Only protect the band when work would still be running once midday arrives.
  // A short day that finishes before the band never needed a reservation, and
  // carving one would fragment a window for no benefit.
  const roomBeforeBand = windows.reduce(
    (sum, window) => sum + Math.max(0, Math.min(window.endMinutes, band.startMinutes) - window.startMinutes),
    0
  );
  if (demandMinutes <= roomBeforeBand) return null;

  const needed = lunch.targetMinutes + lunch.minSurroundingWorkMinutes;

  let bestIndex = -1;
  let bestOverlap = 0;

  windows.forEach((window, index) => {
    const overlap = overlapMinutes(window, band);
    if (overlap < lunch.minMinutes) return;
    if (window.endMinutes - window.startMinutes < needed) return;
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestIndex = index;
    }
  });

  if (bestIndex === -1) return null;

  const window = windows[bestIndex];
  const duration = Math.min(lunch.targetMinutes, bestOverlap);

  // Sit the break inside the band, as late as the window allows, so the morning
  // keeps its momentum rather than being cut short at 11:30.
  const latestStart = Math.min(window.endMinutes, lunch.latestMinutes) - duration;
  const earliestStart = Math.max(window.startMinutes, lunch.earliestMinutes);
  const startMinutes = Math.max(earliestStart, Math.min(latestStart, lunch.earliestMinutes + 30));
  const endMinutes = startMinutes + duration;

  if (startMinutes < window.startMinutes || endMinutes > window.endMinutes) return null;

  /** @type {FreeWindow[]} */
  const split = [];
  for (let i = 0; i < windows.length; i += 1) {
    if (i !== bestIndex) {
      split.push(windows[i]);
      continue;
    }
    if (startMinutes - window.startMinutes >= config.session.minMinutes) {
      split.push({ ...window, endMinutes: startMinutes });
    }
    if (window.endMinutes - endMinutes >= config.session.minMinutes) {
      split.push({ ...window, startMinutes: endMinutes });
    }
  }

  return {
    windows: split,
    block: {
      id: blockId('lunch', dateKey, startMinutes, 'lunch'),
      type: ExecutionBlockType.BREAK,
      dateKey,
      startMinutes,
      endMinutes,
      title: lunch.title,
      isLocked: true,
      source: 'schedulerV1.sessions',
      recoveryKind: 'lunch',
      breakKind: 'long',
    },
  };
}
