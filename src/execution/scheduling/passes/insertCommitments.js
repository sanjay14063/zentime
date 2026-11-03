import { ExecutionBlockType } from '../../models/ExecutionBlock.ts';
import { addDaysToDateKey } from '../../utils/dates.js';
import {
  blockId,
  carveFreeWindows,
  overlapsAny,
} from '../utils.js';
import {
  CONFLICT_POLICY,
  buildConstraintConflict,
  calendarEventPhrase,
  calendarProviderKey,
  calendarProviderLabel,
  dedupeConstraintConflicts,
  formatClockRange,
  isCalendarCommitment,
  isMicrosoftCalendarSource,
} from '../conflictPolicy.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../../models/Commitment.ts').Commitment} Commitment */

const POLICY_ORDER = {
  [CONFLICT_POLICY.FIXED]: 0,
  [CONFLICT_POLICY.PREFERRED]: 1,
  [CONFLICT_POLICY.FLEXIBLE]: 2,
};

/**
 * @param {Commitment} commitment
 * @param {{ dateKey: string, startMinutes: number, endMinutes: number }} placement
 * @param {boolean} [relocated]
 * @returns {ExecutionBlock}
 */
function toCommitmentBlock(commitment, placement, relocated = false) {
  const calendar = isCalendarCommitment(commitment);
  const microsoft = isMicrosoftCalendarSource(commitment.sourceType);
  const overnight = !relocated && commitment.overnightGroupId
    ? {
      overnightGroupId: commitment.overnightGroupId,
      segmentIndex: commitment.segmentIndex,
      segmentTotal: commitment.segmentTotal,
      continuesNextDay: commitment.continuesNextDay,
      continuedFromPreviousDay: commitment.continuedFromPreviousDay,
    }
    : {};

  return {
    id: blockId('cmt', placement.dateKey, placement.startMinutes, commitment.id),
    type: ExecutionBlockType.COMMITMENT,
    dateKey: placement.dateKey,
    startMinutes: placement.startMinutes,
    endMinutes: placement.endMinutes,
    title: commitment.title,
    isLocked: calendar || commitment.conflictPolicy === CONFLICT_POLICY.FIXED,
    source: calendar
      ? (microsoft ? 'schedulerV1.microsoft-calendar' : 'schedulerV1.google-calendar')
      : 'schedulerV1.pass1',
    commitmentId: commitment.id,
    conflictPolicy: commitment.conflictPolicy ?? CONFLICT_POLICY.FIXED,
    ...(commitment.category ? { category: commitment.category } : {}),
    ...(calendar ? {
      category: 'calendar',
      sourceType: microsoft ? 'microsoft_calendar' : 'google_calendar',
    } : {}),
    ...(commitment.calendarId ? { calendarId: commitment.calendarId } : {}),
    ...(commitment.googleEventId ? { googleEventId: commitment.googleEventId } : {}),
    ...(commitment.microsoftEventId ? { microsoftEventId: commitment.microsoftEventId } : {}),
    ...(commitment.htmlLink ? { htmlLink: commitment.htmlLink } : {}),
    ...(commitment.syncedAt ? { syncedAt: commitment.syncedAt } : {}),
    ...(relocated ? {
      previousDateKey: commitment.dateKey,
      previousStartMinutes: commitment.startMinutes,
      previousEndMinutes: commitment.endMinutes,
      rescheduleReason: 'automatic_conflict_resolution',
    } : {}),
    ...overnight,
  };
}

/**
 * @param {Commitment} a
 * @param {Commitment} b
 * @returns {number}
 */
function comparePlacementOrder(a, b) {
  const calendarDiff = Number(isCalendarCommitment(b)) - Number(isCalendarCommitment(a));
  if (calendarDiff !== 0) return calendarDiff;
  const policyDiff = (POLICY_ORDER[a.conflictPolicy] ?? 0) - (POLICY_ORDER[b.conflictPolicy] ?? 0);
  if (policyDiff !== 0) return policyDiff;
  const dateDiff = a.dateKey.localeCompare(b.dateKey);
  if (dateDiff !== 0) return dateDiff;
  return a.startMinutes - b.startMinutes;
}

/**
 * @param {ExecutionContext} context
 * @param {string} dateKey
 * @returns {{ startMinutes: number, endMinutes: number }}
 */
function dayBounds(context, dateKey) {
  const { workingHours } = context.constraints;
  const execWindow = context.executionWindowsByDay?.get(dateKey);
  let startMinutes = execWindow?.executionStarts ?? workingHours.startMinutes;
  let endMinutes = execWindow?.windDownStart ?? workingHours.endMinutes;
  const planningStart = context.planningStart;
  if (planningStart && dateKey === planningStart.dateKey) {
    startMinutes = Math.max(startMinutes, planningStart.minutes);
  }
  return { startMinutes, endMinutes };
}

/**
 * @param {Commitment} commitment
 * @param {ExecutionBlock[]} occupied
 * @param {ExecutionContext} context
 * @param {{ allowOtherDays?: boolean }} [options]
 * @returns {{ dateKey: string, startMinutes: number, endMinutes: number, moved: boolean }|null}
 */
function findPlacement(commitment, occupied, context, options = {}) {
  const duration = commitment.endMinutes - commitment.startMinutes;
  if (duration <= 0) return null;

  const original = {
    dateKey: commitment.dateKey,
    startMinutes: commitment.startMinutes,
    endMinutes: commitment.endMinutes,
  };
  const originalFits = !overlapsAny(occupied, original);
  const planningStart = context.planningStart;
  const originalInPast = Boolean(
    planningStart
    && original.dateKey === planningStart.dateKey
    && original.endMinutes <= planningStart.minutes
  );

  if (originalFits && !originalInPast) {
    return { ...original, moved: false };
  }

  const horizonDays = context.horizonDays ?? 7;
  const dateKeys = options.allowOtherDays
    ? Array.from({ length: horizonDays }, (_, index) => addDaysToDateKey(context.planFromDate, index))
    : [commitment.dateKey];

  let best = null;
  let bestScore = Infinity;

  for (const dateKey of dateKeys) {
    if (dateKey < context.planFromDate) continue;
    const bounds = dayBounds(context, dateKey);
    if (bounds.endMinutes - bounds.startMinutes < duration) continue;

    const windows = carveFreeWindows(dateKey, occupied, bounds.startMinutes, bounds.endMinutes, 1);
    for (const window of windows) {
      if (window.endMinutes - window.startMinutes < duration) continue;
      const preferStart = dateKey === commitment.dateKey
        ? commitment.startMinutes
        : bounds.startMinutes;
      const aligned = preferStart >= window.startMinutes
        && preferStart + duration <= window.endMinutes
        ? preferStart
        : window.startMinutes;
      const snappedEnd = window.endMinutes - duration;
      const starts = [aligned];
      if (snappedEnd >= window.startMinutes && snappedEnd !== aligned) {
        starts.push(snappedEnd);
      }

      for (const startMinutes of starts) {
        if (startMinutes < window.startMinutes || startMinutes + duration > window.endMinutes) {
          continue;
        }
        const dayPenalty = dateKey === commitment.dateKey ? 0 : 10_000;
        const score = Math.abs(startMinutes - preferStart) + dayPenalty;
        if (score < bestScore) {
          bestScore = score;
          best = {
            dateKey,
            startMinutes,
            endMinutes: startMinutes + duration,
            moved: true,
          };
        }
      }
    }
  }

  return best;
}

/**
 * Pass 1 — Place commitments as COMMITMENT blocks by constraint priority.
 *
 * Calendar events and fixed commitments are always placed at their original
 * time. Overlaps between those protected items are recorded as user-actionable
 * conflicts; nothing is deleted. Preferred/flexible commitments relocate when
 * a free slot exists, otherwise they stay put and surface an unresolved conflict.
 *
 * @param {ExecutionContext} context
 * @returns {{
 *   commitmentBlocks: ExecutionBlock[],
 *   constraintConflicts: object[],
 *   state: { commitmentBlocks: ExecutionBlock[], constraintConflicts: object[] },
 * }}
 */
export function insertCommitments(context) {
  /** @type {ExecutionBlock[]} */
  const commitmentBlocks = [];
  /** @type {object[]} */
  const constraintConflicts = [];

  const ordered = [...context.commitments].sort(comparePlacementOrder);

  const overlappingProtected = (range) => commitmentBlocks.filter((block) => (
    block.dateKey === range.dateKey
    && range.startMinutes < block.endMinutes
    && block.startMinutes < range.endMinutes
  ));

  const recordProtectedOverlap = (commitment, original, hits) => {
    const hit = hits[0];
    if (!hit) return;
    const calendarInvolved = isCalendarCommitment(commitment) || isCalendarBlock(hit);
    const otherIsCalendar = isCalendarBlock(hit);
    const selfIsCalendar = isCalendarCommitment(commitment);
    const zenTitle = selfIsCalendar ? hit.title : commitment.title;
    const zenStart = selfIsCalendar ? hit.startMinutes : original.startMinutes;
    const zenEnd = selfIsCalendar ? hit.endMinutes : original.endMinutes;
    const calStart = otherIsCalendar ? hit.startMinutes : original.startMinutes;
    const calEnd = otherIsCalendar ? hit.endMinutes : original.endMinutes;
    const calendarSource = selfIsCalendar
      ? (commitment.sourceType || commitment.source)
      : (hit.sourceType || hit.source);

    let message;
    if (selfIsCalendar && otherIsCalendar) {
      message = `${commitment.title} (${calendarProviderLabel(commitment.sourceType || commitment.source)}) from ${formatClockRange(original.startMinutes, original.endMinutes)} overlaps ${hit.title} (${calendarProviderLabel(hit.sourceType || hit.source)}) from ${formatClockRange(hit.startMinutes, hit.endMinutes)}. ZenTime cannot change either imported calendar event.`;
    } else if (calendarInvolved) {
      message = `${zenTitle} from ${formatClockRange(zenStart, zenEnd)} conflicts with ${calendarEventPhrase(calendarSource)} from ${formatClockRange(calStart, calEnd)}. Nothing was changed. Please choose how you want to resolve this conflict.`;
    } else {
      message = `${commitment.title} from ${formatClockRange(original.startMinutes, original.endMinutes)} conflicts with ${hit.title} from ${formatClockRange(hit.startMinutes, hit.endMinutes)}. Nothing was changed. Please choose how you want to resolve this conflict.`;
    }

    constraintConflicts.push(buildConstraintConflict({
      type: calendarInvolved ? 'calendar-commitment' : 'commitment',
      code: calendarInvolved ? 'calendar.fixed_commitment_overlap' : 'commitment.fixed_overlap',
      severity: 'high',
      requiresUserDecision: true,
      commitmentId: selfIsCalendar ? hit.commitmentId : commitment.id,
      calendarEventId: selfIsCalendar
        ? commitment.id
        : (otherIsCalendar ? hit.commitmentId : undefined),
      overlappingId: hit.commitmentId,
      dateKey: original.dateKey,
      startMinutes: original.startMinutes,
      endMinutes: original.endMinutes,
      provider: calendarProviderKey(calendarSource),
      sourceType: otherIsCalendar
        ? (hit.sourceType || hit.source)
        : (selfIsCalendar ? (commitment.sourceType || commitment.source) : undefined),
      externalEventId: selfIsCalendar
        ? (commitment.microsoftEventId || commitment.googleEventId || commitment.id)
        : (otherIsCalendar ? (hit.microsoftEventId || hit.googleEventId || hit.commitmentId) : undefined),
      eventTitle: calendarInvolved
        ? (selfIsCalendar ? commitment.title : hit.title)
        : undefined,
      commitmentTitle: calendarInvolved
        ? (selfIsCalendar ? hit.title : commitment.title)
        : undefined,
      eventStartMinutes: calendarInvolved ? calStart : undefined,
      eventEndMinutes: calendarInvolved ? calEnd : undefined,
      commitmentStartMinutes: calendarInvolved ? zenStart : undefined,
      commitmentEndMinutes: calendarInvolved ? zenEnd : undefined,
      bothExternal: selfIsCalendar && otherIsCalendar,
      message,
    }));
  };

  for (const commitment of ordered) {
    const calendar = isCalendarCommitment(commitment);
    const policy = commitment.conflictPolicy ?? resolveFallbackPolicy(commitment);
    const original = {
      dateKey: commitment.dateKey,
      startMinutes: commitment.startMinutes,
      endMinutes: commitment.endMinutes,
    };

    if (calendar || policy === CONFLICT_POLICY.FIXED) {
      const hits = overlappingProtected(original);
      if (hits.length > 0) {
        recordProtectedOverlap(commitment, original, hits);
      }
      commitmentBlocks.push(toCommitmentBlock(commitment, original, false));
      continue;
    }

    const allowOtherDays = policy !== CONFLICT_POLICY.FIXED;
    const placement = findPlacement(commitment, commitmentBlocks, context, { allowOtherDays });

    if (!placement) {
      const hits = overlappingProtected(original);
      const calendarHit = hits.find((block) => isCalendarBlock(block));
      constraintConflicts.push(buildConstraintConflict({
        type: calendarHit ? 'calendar-commitment' : 'commitment',
        code: calendarHit ? 'calendar.commitment_no_slot' : 'commitment.no_slot',
        severity: 'medium',
        requiresUserDecision: true,
        commitmentId: commitment.id,
        calendarEventId: calendarHit?.commitmentId,
        overlappingId: hits[0]?.commitmentId,
        dateKey: original.dateKey,
        startMinutes: original.startMinutes,
        endMinutes: original.endMinutes,
        provider: calendarHit ? calendarProviderKey(calendarHit.sourceType || calendarHit.source) : undefined,
        sourceType: calendarHit ? (calendarHit.sourceType || calendarHit.source) : undefined,
        externalEventId: calendarHit
          ? (calendarHit.microsoftEventId || calendarHit.googleEventId || calendarHit.commitmentId)
          : undefined,
        eventTitle: calendarHit?.title,
        commitmentTitle: commitment.title,
        eventStartMinutes: calendarHit?.startMinutes,
        eventEndMinutes: calendarHit?.endMinutes,
        commitmentStartMinutes: original.startMinutes,
        commitmentEndMinutes: original.endMinutes,
        message: calendarHit
          ? `${commitment.title} from ${formatClockRange(original.startMinutes, original.endMinutes)} conflicts with ${calendarEventPhrase(calendarHit.sourceType || calendarHit.source)} and no suitable alternative time was found. The commitment was kept. The calendar event was not changed.`
          : `${commitment.title} from ${formatClockRange(original.startMinutes, original.endMinutes)} could not be moved to a free slot and was kept in place.`,
      }));
      commitmentBlocks.push(toCommitmentBlock(commitment, original, false));
      continue;
    }

    if (placement.moved) {
      const calendarBlock = commitmentBlocks.find((block) => (
        isCalendarBlock(block)
        && block.dateKey === original.dateKey
        && original.startMinutes < block.endMinutes
        && block.startMinutes < original.endMinutes
      ));
      const calendarHit = Boolean(calendarBlock);
      constraintConflicts.push(buildConstraintConflict({
        type: calendarHit ? 'calendar-commitment' : 'commitment-moved',
        code: calendarHit ? 'calendar.commitment_relocated' : 'commitment.relocated',
        severity: 'low',
        requiresUserDecision: false,
        commitmentId: commitment.id,
        dateKey: placement.dateKey,
        startMinutes: placement.startMinutes,
        endMinutes: placement.endMinutes,
        previousDateKey: original.dateKey,
        previousStartMinutes: original.startMinutes,
        previousEndMinutes: original.endMinutes,
        message: calendarHit
          ? `${commitment.title} overlapped ${calendarEventPhrase(calendarBlock.sourceType || calendarBlock.source)}, so it was moved to ${formatClockRange(placement.startMinutes, placement.endMinutes)}. You can restore the previous time.`
          : `${commitment.title} was moved to ${formatClockRange(placement.startMinutes, placement.endMinutes)} so both the commitment and other work could be scheduled. You can restore the previous time.`,
      }));
    }

    commitmentBlocks.push(toCommitmentBlock(commitment, placement, placement.moved));
  }

  return {
    commitmentBlocks,
    constraintConflicts: dedupeConstraintConflicts(constraintConflicts),
    state: {
      commitmentBlocks,
      constraintConflicts: dedupeConstraintConflicts(constraintConflicts),
    },
  };
}

/**
 * @param {Commitment} commitment
 * @returns {'fixed'|'preferred'|'flexible'}
 */
function resolveFallbackPolicy(commitment) {
  if (commitment.isHard === false) return CONFLICT_POLICY.FLEXIBLE;
  return CONFLICT_POLICY.FIXED;
}

/**
 * @param {ExecutionBlock} block
 * @returns {boolean}
 */
function isCalendarBlock(block) {
  return isCalendarCommitment(block)
    || String(block.source ?? '').includes('google')
    || String(block.source ?? '').includes('microsoft');
}
