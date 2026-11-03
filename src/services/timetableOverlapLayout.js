/**
 * Timetable overlap detection utilities.
 *
 * Used for overlap interval calculation and tests. Conflict resolution UX lives
 * in timetableConflicts.js and TimetableConflictModal.
 */

import { rangesOverlapMinutes } from '../execution/scheduling/utils.js';
import { isProtectedRecoveryBlock } from '../execution/adapters/blockSemantics.js';

/** @typedef {'none' | 'intentional' | 'unresolved'} SchedulingConflictStatus */

/**
 * @typedef {Object} ScheduleConflictPartner
 * @property {string} id
 * @property {string} title
 * @property {number} startMinutes
 * @property {number} endMinutes
 * @property {number} overlapStartMinutes
 * @property {number} overlapEndMinutes
 * @property {number} overlapDurationMinutes
 */

/**
 * @param {Record<string, unknown>} block
 * @returns {boolean}
 */
export function isSchedulableConflictBlock(block) {
  if (!block) return false;
  if (isProtectedRecoveryBlock(block)) return false;
  if (String(block.type ?? '').toLowerCase() === 'recovery') return false;
  const start = Number(block.startMinutes ?? block.startTime);
  const end = Number(block.endMinutes ?? block.endTime);
  return Number.isFinite(start) && Number.isFinite(end) && end > start;
}

/**
 * @param {{ startMinutes: number, endMinutes: number }} a
 * @param {{ startMinutes: number, endMinutes: number }} b
 * @returns {boolean}
 */
export function blocksOverlap(a, b) {
  return rangesOverlapMinutes(a, b);
}

/**
 * @param {number} startA
 * @param {number} endA
 * @param {number} startB
 * @param {number} endB
 * @returns {{ startMinutes: number, endMinutes: number, durationMinutes: number } | null}
 */
export function computeOverlapInterval(startA, endA, startB, endB) {
  if (!blocksOverlap(
    { startMinutes: startA, endMinutes: endA },
    { startMinutes: startB, endMinutes: endB },
  )) {
    return null;
  }

  const startMinutes = Math.max(startA, startB);
  const endMinutes = Math.min(endA, endB);
  return {
    startMinutes,
    endMinutes,
    durationMinutes: endMinutes - startMinutes,
  };
}

/**
 * @param {Record<string, unknown>} block
 * @returns {string}
 */
function blockKey(block) {
  return String(block.id ?? `${block.name}-${block.startMinutes}-${block.endMinutes}`);
}

/**
 * @param {Record<string, unknown>} block
 * @returns {{ startMinutes: number, endMinutes: number, id: string, title: string }}
 */
function normalizeBlockRange(block) {
  return {
    id: blockKey(block),
    title: String(block.name || block.title || 'Event'),
    startMinutes: Number(block.startMinutes ?? block.startTime ?? 0),
    endMinutes: Number(block.endMinutes ?? block.endTime ?? 0),
  };
}

/**
 * Find all overlapping pairs among schedulable blocks for one day.
 *
 * @param {Record<string, unknown>[]} blocks
 * @returns {Array<{ a: Record<string, unknown>, b: Record<string, unknown>, overlap: { startMinutes: number, endMinutes: number, durationMinutes: number } }>}
 */
export function findScheduleConflictPairs(blocks) {
  const schedulable = (blocks ?? []).filter(isSchedulableConflictBlock);
  /** @type {Array<{ a: Record<string, unknown>, b: Record<string, unknown>, overlap: { startMinutes: number, endMinutes: number, durationMinutes: number } }>} */
  const pairs = [];

  for (let i = 0; i < schedulable.length; i += 1) {
    const a = normalizeBlockRange(schedulable[i]);
    for (let j = i + 1; j < schedulable.length; j += 1) {
      const b = normalizeBlockRange(schedulable[j]);
      const overlap = computeOverlapInterval(
        a.startMinutes,
        a.endMinutes,
        b.startMinutes,
        b.endMinutes,
      );
      if (!overlap) continue;
      pairs.push({ a: schedulable[i], b: schedulable[j], overlap });
    }
  }

  return pairs;
}

/**
 * @param {Record<string, unknown>[]} blocks
 * @returns {Record<string, unknown>[]}
 */
export function enrichBlocksWithScheduleConflicts(blocks) {
  const schedulable = (blocks ?? []).filter(isSchedulableConflictBlock);
  if (schedulable.length < 2) {
    return (blocks ?? []).map((block) => ({
      ...block,
      hasScheduleConflict: false,
      scheduleConflicts: [],
    }));
  }

  /** @type {Map<string, ScheduleConflictPartner[]>} */
  const conflictsByKey = new Map();

  for (let i = 0; i < schedulable.length; i += 1) {
    const left = normalizeBlockRange(schedulable[i]);
    for (let j = i + 1; j < schedulable.length; j += 1) {
      const right = normalizeBlockRange(schedulable[j]);
      const overlap = computeOverlapInterval(
        left.startMinutes,
        left.endMinutes,
        right.startMinutes,
        right.endMinutes,
      );
      if (!overlap) continue;

      const leftPartner = {
        id: right.id,
        title: right.title,
        startMinutes: right.startMinutes,
        endMinutes: right.endMinutes,
        overlapStartMinutes: overlap.startMinutes,
        overlapEndMinutes: overlap.endMinutes,
        overlapDurationMinutes: overlap.durationMinutes,
      };
      const rightPartner = {
        id: left.id,
        title: left.title,
        startMinutes: left.startMinutes,
        endMinutes: left.endMinutes,
        overlapStartMinutes: overlap.startMinutes,
        overlapEndMinutes: overlap.endMinutes,
        overlapDurationMinutes: overlap.durationMinutes,
      };

      if (!conflictsByKey.has(left.id)) conflictsByKey.set(left.id, []);
      if (!conflictsByKey.has(right.id)) conflictsByKey.set(right.id, []);
      conflictsByKey.get(left.id).push(leftPartner);
      conflictsByKey.get(right.id).push(rightPartner);
    }
  }

  return (blocks ?? []).map((block) => {
    const key = blockKey(block);
    const scheduleConflicts = conflictsByKey.get(key) ?? [];
    return {
      ...block,
      hasScheduleConflict: scheduleConflicts.length > 0,
      scheduleConflicts,
    };
  });
}

/**
 * @param {Record<string, unknown>} block
 * @returns {SchedulingConflictStatus}
 */
export function getSchedulingConflictStatus(block) {
  if (block.schedulingConflictStatus === 'intentional') return 'intentional';
  if (block.hasScheduleConflict) return 'unresolved';
  return 'none';
}

/**
 * Build accessible label and tooltip text for a conflicted block.
 *
 * @param {Record<string, unknown>} block
 * @param {string} timeRange
 * @returns {string}
 */
export function buildScheduleConflictAriaLabel(block, timeRange) {
  const title = String(block.name || block.title || 'Event');
  const partners = block.scheduleConflicts ?? [];
  if (!partners.length) return `${title}, ${timeRange}`;

  const status = getSchedulingConflictStatus(block);
  const prefix = status === 'intentional'
    ? 'Scheduling conflict accepted'
    : 'Scheduling conflict';

  const partnerText = partners.map((partner) => (
    `${partner.title} (${formatMinutes(partner.overlapStartMinutes)}–${formatMinutes(partner.overlapEndMinutes)})`
  )).join('; ');

  return `${title}, ${timeRange}. ${prefix}: overlaps with ${partnerText}.`;
}

/**
 * @param {Record<string, unknown>} block
 * @returns {string}
 */
export function buildScheduleConflictSummary(block) {
  const partners = block.scheduleConflicts ?? [];
  if (!partners.length) return '';

  const status = getSchedulingConflictStatus(block);
  const lead = status === 'intentional'
    ? 'Conflict accepted · overlaps with'
    : 'Scheduling conflict · overlaps with';

  return `${lead} ${partners.map((p) => p.title).join(', ')}`;
}

/**
 * @param {number} minutes
 * @returns {string}
 */
function formatMinutes(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Compute overlap regions relative to a block's top edge (for in-block markers).
 *
 * @param {Record<string, unknown>} block
 * @returns {Array<{ topMinutes: number, durationMinutes: number, startMinutes: number, endMinutes: number }>}
 */
export function getBlockConflictRegions(block) {
  const blockStart = Number(block.startMinutes ?? block.startTime ?? 0);
  return (block.scheduleConflicts ?? []).map((partner) => ({
    topMinutes: partner.overlapStartMinutes - blockStart,
    durationMinutes: partner.overlapDurationMinutes,
    startMinutes: partner.overlapStartMinutes,
    endMinutes: partner.overlapEndMinutes,
  }));
}
