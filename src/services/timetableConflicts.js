/**
 * Timetable conflict detection and resolution helpers.
 *
 * Classifies overlapping schedule items for the Add/Move event flow.
 */

import { rangesOverlapMinutes, CLOCK_GRANULARITY_MINUTES, ceilToClockGrid } from '../execution/scheduling/utils.js';
import { toLocalDateKey } from './dayPlanner.js';
import { formatDisplayTimeRange } from './normalization.js';

/** @typedef {'protected' | 'fixed' | 'flexible' | 'task'} ConflictKind */

/**
 * @typedef {Object} TimetableConflict
 * @property {string} id
 * @property {string} title
 * @property {number} startMinutes
 * @property {number} endMinutes
 * @property {ConflictKind} kind
 * @property {string} [taskId]
 * @property {string} [commitmentId]
 * @property {string} [anchorId]
 * @property {string} [sourceType]
 * @property {boolean} [isRecurring]
 */

/**
 * @typedef {Object} ConflictAnalysis
 * @property {boolean} canCreateDirectly
 * @property {'fixed' | 'protected' | 'flexible' | 'task' | 'commitment' | null} primaryKind
 * @property {TimetableConflict[]} conflicts
 * @property {{ day: number, startMinutes: number, endMinutes: number, title?: string }} [proposal]
 * @property {Record<string, ConflictResolution>} [resolutions]
 */

/**
 * @typedef {Object} ShiftAfterProposal
 * @property {boolean} feasible
 * @property {number} [startMinutes]
 * @property {number} [endMinutes]
 * @property {number} [duration]
 * @property {string} [reason]
 */

/**
 * @typedef {Object} ConflictResolution
 * @property {boolean} canKeepBoth
 * @property {ShiftAfterProposal|null} shiftAfter
 * @property {'soft' | 'preferred' | 'hard'} [rigidity]
 * @property {boolean} [canReschedule]
 * @property {boolean} [canSkip]
 */

const WEEKDAY_INDICES = [1, 2, 3, 4, 5];

/**
 * @param {Date} weekStart
 * @param {number} dayOfWeek 0=Sun … 6=Sat
 * @returns {string}
 */
export function dateKeyForWeekDay(weekStart, dayOfWeek) {
  const weekStartDay = weekStart.getDay();
  const dayOffset = weekStartDay === 1
    ? (dayOfWeek === 0 ? 6 : dayOfWeek - 1)
    : (dayOfWeek - weekStartDay + 7) % 7;
  const date = new Date(weekStart);
  date.setDate(date.getDate() + dayOffset);
  return toLocalDateKey(date);
}

/**
 * @param {Record<string, unknown>|null|undefined} anchor
 * @returns {boolean}
 */
export function isSleepAnchor(anchor) {
  if (!anchor) return false;
  const type = String(anchor.type ?? '').toLowerCase();
  const title = String(anchor.title ?? anchor.name ?? '').toLowerCase();
  return type === 'sleep' || title.includes('sleep');
}

/**
 * @param {Record<string, unknown>} block
 * @param {Object} context
 * @param {Map<string, Record<string, unknown>>} [context.anchorsById]
 * @param {Map<string, Record<string, unknown>>} [context.userBlocksById]
 * @returns {ConflictKind}
 */
export function classifyScheduleBlock(block, context = {}) {
  const sourceType = String(block.sourceType ?? '').toLowerCase();
  const layer = String(block.layer ?? '').toLowerCase();
  const type = String(block.type ?? '').toLowerCase();

  if (
    sourceType === 'task'
    || layer === 'generated'
    || block.isGeneratedSchedule
    || (type === 'scheduled' && block.taskId)
  ) {
    return 'task';
  }

  if (type === 'recovery' || sourceType === 'recovery' || sourceType === 'lunch') {
    return 'protected';
  }

  const commitmentId = block.commitmentId
    ? String(block.commitmentId).replace(/--d\d+$/, '')
    : null;
  const anchorId = extractAnchorId(block);
  const anchorsById = context.anchorsById ?? new Map();
  const userBlocksById = context.userBlocksById ?? new Map();

  const anchor = (anchorId && anchorsById.get(anchorId))
    || (commitmentId && anchorsById.get(commitmentId))
    || null;

  if (isSleepAnchor(anchor) || String(block.category ?? '').toLowerCase() === 'sleep') {
    return 'protected';
  }

  if (sourceType === 'google_calendar' || sourceType === 'microsoft_calendar' || sourceType === 'outlook' || sourceType === 'calendar') {
    return 'fixed';
  }

  if (block.isUserTimetableEvent) {
    const level = block.rigidityLevel;
    if (level === 'soft' || level === 'preferred' || level === 'flexible') return 'flexible';
    return 'fixed';
  }

  const parentBlockId = block.parentBlockId ?? block.id?.replace(/_\d+$/, '');
  const userBlock = parentBlockId ? userBlocksById.get(String(parentBlockId).replace(/_\d+$/, '')) : null;
  const rigidity = anchor?.rigidityLevel
    ?? userBlock?.rigidityLevel
    ?? block.rigidityLevel;

  if (rigidity === 'soft' || rigidity === 'preferred' || rigidity === 'flexible') return 'flexible';
  return 'fixed';
}

/**
 * @param {Record<string, unknown>} block
 * @returns {string|null}
 */
export function extractAnchorId(block) {
  const commitmentId = block.commitmentId ? String(block.commitmentId) : null;
  if (commitmentId) return commitmentId.replace(/--d\d+$/, '');

  const id = String(block.id ?? '');
  const anchorMatch = id.match(/^anchor-([^-]+)-/);
  if (anchorMatch) return anchorMatch[1];

  return null;
}

/**
 * @param {Record<number, unknown[]>} weekBlocks
 * @param {number} day
 * @param {number} startMinutes
 * @param {number} endMinutes
 * @param {Object} [options]
 * @param {Set<string>} [options.excludeIds]
 * @returns {Record<string, unknown>[]}
 */
export function findOverlappingBlocks(weekBlocks, day, startMinutes, endMinutes, options = {}) {
  const excludeIds = options.excludeIds ?? new Set();
  const candidate = { startMinutes, endMinutes };
  const dayBlocks = weekBlocks?.[day] ?? [];

  return dayBlocks.filter((block) => {
    const blockId = String(block.id ?? '');
    const parentId = block.parentBlockId ? String(block.parentBlockId) : null;
    if (excludeIds.has(blockId) || (parentId && excludeIds.has(parentId))) return false;

    const blockStart = Number(block.startMinutes ?? block.startTime ?? 0);
    const blockEnd = Number(block.endMinutes ?? block.endTime ?? 0);
    if (blockEnd <= blockStart) return false;

    return rangesOverlapMinutes(candidate, { startMinutes: blockStart, endMinutes: blockEnd });
  });
}

/**
 * @param {Object} params
 * @returns {ConflictAnalysis}
 */
export function analyzeTimetableConflicts({
  day,
  startMinutes,
  endMinutes,
  weekBlocks = {},
  recurringAnchors = [],
  userBlocks = [],
  excludeBlockId = null,
  excludeIds: extraExcludeIds = [],
}) {
  const excludeIds = new Set(extraExcludeIds.map(String));
  if (excludeBlockId) {
    excludeIds.add(String(excludeBlockId));
  }

  const anchorsById = new Map(recurringAnchors.map((a) => [String(a.id), a]));
  const userBlocksById = new Map(userBlocks.map((b) => [String(b.id), b]));
  const context = { anchorsById, userBlocksById };

  const overlapping = findOverlappingBlocks(
    weekBlocks,
    day,
    startMinutes,
    endMinutes,
    { excludeIds },
  );

  /** @type {TimetableConflict[]} */
  const conflicts = overlapping.map((block) => {
    const kind = classifyScheduleBlock(block, context);
    const anchorId = extractAnchorId(block);
    return {
      id: String(block.id),
      title: String(block.name || block.title || 'Scheduled item'),
      startMinutes: Number(block.startMinutes ?? block.startTime ?? 0),
      endMinutes: Number(block.endMinutes ?? block.endTime ?? 0),
      kind,
      taskId: block.taskId ? String(block.taskId) : undefined,
      commitmentId: block.commitmentId ? String(block.commitmentId) : undefined,
      anchorId: anchorId ?? undefined,
      sourceType: block.sourceType ? String(block.sourceType) : undefined,
      htmlLink: block.htmlLink ? String(block.htmlLink) : undefined,
      isRecurring: Boolean(block.isOccurrence || block.parentBlockId || anchorId),
    };
  });

  if (conflicts.length === 0) {
    return { canCreateDirectly: true, primaryKind: null, conflicts: [] };
  }

  const hasFixed = conflicts.some((c) => c.kind === 'fixed');
  const hasProtected = conflicts.some((c) => c.kind === 'protected');
  const hasFlexible = conflicts.some((c) => c.kind === 'flexible');
  const hasTask = conflicts.some((c) => c.kind === 'task');

  const hasCommitment = hasFixed || hasFlexible;

  if (hasCommitment) {
    return { canCreateDirectly: false, primaryKind: 'commitment', conflicts };
  }

  if (hasProtected && !hasTask) {
    return { canCreateDirectly: false, primaryKind: 'protected', conflicts };
  }

  if (hasTask) {
    return { canCreateDirectly: false, primaryKind: 'task', conflicts };
  }

  if (hasProtected) {
    return { canCreateDirectly: false, primaryKind: 'protected', conflicts };
  }

  return { canCreateDirectly: false, primaryKind: null, conflicts };
}

/**
 * @param {TimetableConflict} conflict
 * @returns {boolean}
 */
export function isCommitmentConflict(conflict) {
  return conflict.kind === 'fixed' || conflict.kind === 'flexible';
}

/**
 * @param {TimetableConflict} conflict
 * @param {Object} [context]
 * @returns {'soft' | 'preferred' | 'hard'}
 */
export function getCommitmentRigidity(conflict, context = {}) {
  const anchorsById = context.anchorsById ?? new Map();
  const userBlocksById = context.userBlocksById ?? new Map();
  const anchorId = conflict.anchorId
    ?? conflict.commitmentId?.replace(/--d\d+$/, '');
  const anchor = anchorId ? anchorsById.get(anchorId) : null;
  const userBlock = anchorId ? userBlocksById.get(anchorId) : null;
  const rigidity = anchor?.rigidityLevel ?? userBlock?.rigidityLevel;

  if (rigidity === 'preferred' || rigidity === 'semi-flexible') return 'preferred';
  if (rigidity === 'soft' || rigidity === 'flexible') return 'soft';
  if (rigidity === 'hard' || rigidity === 'fixed' || rigidity === 'protected') return 'hard';
  if (conflict.sourceType === 'google_calendar' || conflict.sourceType === 'microsoft_calendar' || conflict.sourceType === 'outlook' || conflict.sourceType === 'calendar') return 'hard';
  if (conflict.kind === 'flexible') return 'soft';
  return 'hard';
}

/**
 * Resolve one conflict at a time — commitments first, then tasks, then protected.
 *
 * @param {TimetableConflict[]} conflicts
 * @param {Set<string>|string[]} [resolvedIds]
 * @returns {TimetableConflict|null}
 */
export function getActiveConflict(conflicts, resolvedIds = []) {
  const resolved = resolvedIds instanceof Set ? resolvedIds : new Set(resolvedIds);
  const unresolved = conflicts.filter((c) => !resolved.has(c.id));
  const commitment = unresolved.find((c) => isCommitmentConflict(c));
  if (commitment) return commitment;
  const task = unresolved.find((c) => c.kind === 'task');
  if (task) return task;
  return unresolved.find((c) => c.kind === 'protected') ?? null;
}

/**
 * @param {TimetableConflict} conflict
 * @param {ConflictResolution|null|undefined} resolution
 * @returns {{ moveAfter: boolean, reschedule: boolean, skip: boolean, keep: boolean, cancel: boolean, rigidity: 'soft'|'preferred'|'hard'|null }}
 */
export function getConflictResolutionOptions(conflict, resolution) {
  const sourceType = String(conflict.sourceType ?? '').toLowerCase();
  if (sourceType === 'google_calendar' || sourceType === 'calendar') {
    return {
      moveAfter: false,
      reschedule: false,
      skip: false,
      keep: true,
      cancel: true,
      rigidity: 'hard',
      resolveInGoogleCalendar: true,
    };
  }

  if (sourceType === 'microsoft_calendar' || sourceType === 'outlook') {
    return {
      moveAfter: false,
      reschedule: false,
      skip: false,
      keep: true,
      cancel: true,
      rigidity: 'hard',
      resolveInOutlookCalendar: true,
    };
  }

  if (conflict.kind === 'task') {
    return {
      moveAfter: false,
      reschedule: true,
      skip: false,
      keep: true,
      cancel: true,
      rigidity: null,
    };
  }

  if (conflict.kind === 'protected') {
    return {
      moveAfter: false,
      reschedule: false,
      skip: false,
      keep: false,
      cancel: true,
      rigidity: null,
    };
  }

  if (!isCommitmentConflict(conflict)) {
    return {
      moveAfter: false,
      reschedule: false,
      skip: false,
      keep: true,
      cancel: true,
      rigidity: null,
    };
  }

  return {
    moveAfter: Boolean(resolution?.shiftAfter?.feasible),
    reschedule: resolution?.canReschedule !== false,
    skip: resolution?.canSkip !== false,
    keep: true,
    cancel: true,
    rigidity: resolution?.rigidity ?? 'hard',
  };
}

/**
 * @param {TimetableConflict} conflict
 * @returns {string}
 */
export function formatConflictTimeRange(conflict) {
  return formatDisplayTimeRange(conflict.startMinutes, conflict.endMinutes);
}

/**
 * @param {number} innerStart
 * @param {number} innerEnd
 * @param {number} outerStart
 * @param {number} outerEnd
 * @returns {boolean}
 */
export function isFullyEngulfed(innerStart, innerEnd, outerStart, outerEnd) {
  return outerStart <= innerStart && outerEnd >= innerEnd;
}

/**
 * Compute where a flexible commitment would land if shifted immediately after
 * the conflicting (proposed) event.
 *
 * @param {{ startMinutes: number, endMinutes: number }} commitment
 * @param {{ startMinutes: number, endMinutes: number }} proposedEvent
 * @returns {{ startMinutes: number, endMinutes: number, duration: number } | null}
 */
export function computeShiftAfterProposal(commitment, proposedEvent) {
  const duration = commitment.endMinutes - commitment.startMinutes;
  if (!(duration > 0)) return null;

  const newStart = proposedEvent.endMinutes;
  const newEnd = newStart + duration;
  return { startMinutes: newStart, endMinutes: newEnd, duration };
}

/**
 * Validate whether an interval can be occupied without violating hard constraints.
 *
 * @param {Object} params
 * @returns {{ feasible: boolean, reason?: string, kind?: ConflictKind, title?: string }}
 */
export function validateProposedInterval({
  day,
  startMinutes,
  endMinutes,
  weekBlocks = {},
  recurringAnchors = [],
  userBlocks = [],
  executionWindowsByDay = null,
  weekStart,
  excludeIds = new Set(),
}) {
  if (!(endMinutes > startMinutes)) {
    return { feasible: false, reason: 'invalid_range' };
  }

  if (endMinutes > 24 * 60) {
    return { feasible: false, reason: 'crosses_midnight' };
  }

  const dateKey = weekStart ? dateKeyForWeekDay(weekStart, day) : null;
  const window = dateKey && executionWindowsByDay?.[dateKey]
    ? executionWindowsByDay[dateKey]
    : { startMinutes: 6 * 60, endMinutes: 23 * 60 };

  const searchStart = Number(window.startMinutes ?? window.wakeMinutes ?? 6 * 60);
  const searchEnd = Number(window.endMinutes ?? window.sleepStart ?? 23 * 60);

  if (startMinutes < searchStart || endMinutes > searchEnd) {
    return { feasible: false, reason: 'outside_availability' };
  }

  const anchorsById = new Map(recurringAnchors.map((a) => [String(a.id), a]));
  const userBlocksById = new Map(userBlocks.map((b) => [String(b.id), b]));
  const context = { anchorsById, userBlocksById };

  const overlapping = findOverlappingBlocks(
    weekBlocks,
    day,
    startMinutes,
    endMinutes,
    { excludeIds },
  );

  for (const block of overlapping) {
    const kind = classifyScheduleBlock(block, context);
    return {
      feasible: false,
      reason: 'overlap',
      kind,
      title: String(block.name || block.title || 'Scheduled item'),
    };
  }

  return { feasible: true };
}

/**
 * @param {TimetableConflict} conflict
 * @param {{ day: number, startMinutes: number, endMinutes: number }} proposal
 * @param {Object} context
 * @returns {ShiftAfterProposal}
 */
export function evaluateShiftAfter(conflict, proposal, context) {
  if (!isCommitmentConflict(conflict)) {
    return { feasible: false, reason: 'not_commitment' };
  }

  const shift = computeShiftAfterProposal(conflict, proposal);
  if (!shift) {
    return { feasible: false, reason: 'invalid_duration' };
  }

  const excludeIds = new Set([conflict.id]);
  if (conflict.anchorId) excludeIds.add(conflict.anchorId);
  if (conflict.commitmentId) {
    excludeIds.add(conflict.commitmentId.replace(/--d\d+$/, ''));
  }

  const validation = validateProposedInterval({
    day: proposal.day,
    startMinutes: shift.startMinutes,
    endMinutes: shift.endMinutes,
    weekBlocks: context.weekBlocks,
    recurringAnchors: context.recurringAnchors,
    userBlocks: context.userBlocks,
    executionWindowsByDay: context.executionWindowsByDay,
    weekStart: context.weekStart,
    excludeIds,
  });

  return {
    ...shift,
    feasible: validation.feasible,
    reason: validation.reason,
    kind: validation.kind,
    title: validation.title,
  };
}

/**
 * Attach per-conflict resolution metadata (shift-after feasibility, keep-both).
 *
 * @param {ConflictAnalysis} analysis
 * @param {{ day: number, startMinutes: number, endMinutes: number, title?: string }} proposal
 * @param {Object} context
 * @returns {ConflictAnalysis}
 */
export function enrichConflictAnalysis(analysis, proposal, context) {
  /** @type {Record<string, ConflictResolution>} */
  const resolutions = {};

  const anchorsById = new Map((context.recurringAnchors ?? []).map((a) => [String(a.id), a]));
  const userBlocksById = new Map((context.userBlocks ?? []).map((b) => [String(b.id), b]));
  const rigidityContext = { anchorsById, userBlocksById };

  for (const conflict of analysis.conflicts) {
    const isCommitment = isCommitmentConflict(conflict);
    resolutions[conflict.id] = {
      canKeepBoth: !isFullyEngulfed(
        conflict.startMinutes,
        conflict.endMinutes,
        proposal.startMinutes,
        proposal.endMinutes,
      ),
      shiftAfter: isCommitment
        ? evaluateShiftAfter(conflict, proposal, context)
        : null,
      rigidity: isCommitment ? getCommitmentRigidity(conflict, rigidityContext) : undefined,
      canReschedule: isCommitment,
      canSkip: isCommitment,
    };
  }

  return { ...analysis, proposal, resolutions };
}

/**
 * Find a feasible alternative slot on the same day.
 *
 * @param {Object} params
 * @returns {{ startMinutes: number, endMinutes: number } | null}
 */
export function findAlternativeSlot({
  day,
  duration,
  weekBlocks = {},
  executionWindowsByDay = null,
  weekStart,
  excludeIds = new Set(),
}) {
  if (!(duration > 0)) return null;

  const dateKey = weekStart ? dateKeyForWeekDay(weekStart, day) : null;
  const window = dateKey && executionWindowsByDay?.[dateKey]
    ? executionWindowsByDay[dateKey]
    : { startMinutes: 6 * 60, endMinutes: 23 * 60 };

  const searchStart = ceilToClockGrid(Number(window.startMinutes ?? window.wakeMinutes ?? 6 * 60));
  const searchEnd = Number(window.endMinutes ?? window.sleepStart ?? 23 * 60);
  const step = CLOCK_GRANULARITY_MINUTES;

  for (let start = searchStart; start + duration <= searchEnd; start += step) {
    const end = start + duration;
    const overlaps = findOverlappingBlocks(weekBlocks, day, start, end, { excludeIds });
    if (overlaps.length === 0) {
      return { startMinutes: start, endMinutes: end };
    }
  }

  return null;
}

/**
 * Build a default recurrence rule from UI selection.
 *
 * @param {string} repeatValue
 * @param {number} [dayOfWeek]
 * @returns {Record<string, unknown>|null}
 */
export function buildRecurrenceRule(repeatValue, dayOfWeek = 1) {
  if (!repeatValue || repeatValue === 'none') return null;
  if (repeatValue === 'daily') return { type: 'daily' };
  if (repeatValue === 'weekdays') return { type: 'weekly', daysOfWeek: WEEKDAY_INDICES };
  if (repeatValue === 'weekly') return { type: 'weekly', daysOfWeek: [dayOfWeek] };
  return null;
}

/**
 * @param {Record<string, unknown>|null|undefined} recurrenceRule
 * @returns {string}
 */
export function recurrenceRuleToSelectValue(recurrenceRule) {
  if (!recurrenceRule) return 'none';
  if (recurrenceRule.type === 'daily') return 'daily';
  if (recurrenceRule.type === 'weekly') {
    const days = Array.isArray(recurrenceRule.daysOfWeek) ? recurrenceRule.daysOfWeek.map(Number).sort() : [];
    if (days.length === 5 && WEEKDAY_INDICES.every((d, i) => days[i] === d)) return 'weekdays';
    return 'weekly';
  }
  return 'none';
}

/**
 * Default rigidity for manually placed timetable events.
 * @returns {'hard'}
 */
export function defaultManualEventRigidity() {
  return 'hard';
}
