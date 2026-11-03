import { doc, getDoc, setDoc, updateDoc, arrayUnion } from 'firebase/firestore';
import { db } from '../firebase/config';
import {
  calendarProviderKey,
  canonicalConstraintPartyId,
  formatClockRange,
  isExternalCalendarSource,
} from '../execution/scheduling/conflictPolicy.js';
import { ceilToClockGrid } from '../execution/scheduling/utils.js';
import { analyzeTimetableConflicts, findAlternativeSlot } from './timetableConflicts.js';

export const SCHEDULE_CONFLICT_STATUS = {
  UNRESOLVED: 'unresolved',
  RESOLVED: 'resolved',
  DISMISSED: 'dismissed',
};

export const SCHEDULE_CONFLICT_RESOLUTION = {
  KEEP_CALENDAR: 'keep_calendar',
  KEEP_COMMITMENT: 'keep_commitment',
  CHOOSE_TIME: 'choose_time',
  DECIDE_LATER: 'decide_later',
  PROVIDER_DISCONNECTED: 'provider_disconnected',
};

export const SCHEDULE_CONFLICTS_FIELD = 'scheduleConflicts';
export const REMIND_LATER_STORAGE_BASE = 'zentime.scheduleConflictRemindLater';

const stripSegment = (id) => canonicalConstraintPartyId(id);

export function remindLaterStorageKey(uid) {
  return uid ? `${REMIND_LATER_STORAGE_BASE}.${uid}` : REMIND_LATER_STORAGE_BASE;
}

export function readRemindLater(uid) {
  if (typeof window === 'undefined' || !uid) return false;
  try {
    return window.sessionStorage.getItem(remindLaterStorageKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function writeRemindLater(uid, value = true) {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const key = remindLaterStorageKey(uid);
    if (value) window.sessionStorage.setItem(key, '1');
    else window.sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function clearRemindLater(uid) {
  writeRemindLater(uid, false);
}

export function unresolvedConflictAttentionLabel(count) {
  const n = Number(count) || 0;
  if (n <= 0) return null;
  if (n === 1) return '1 scheduling conflict needs your attention';
  return `${n} scheduling conflicts need your attention`;
}

/**
 * Show the launch recovery dialog once per visit when stored unresolved
 * conflicts exist. Snoozing lasts until reload so a new launch resurfaces them.
 */
export function shouldSurfaceLaunchRecovery({
  loaded = false,
  unresolvedCount = 0,
  alreadySurfaced = false,
  snoozedThisVisit = false,
} = {}) {
  if (!loaded || alreadySurfaced || snoozedThisVisit) return false;
  return Number(unresolvedCount) > 0;
}

export function isCalendarSchedulingConflict(conflict) {
  if (!conflict) return false;
  if (conflict.bothExternal) return false;
  if (conflict.type !== 'calendar-commitment') return false;
  if (!conflict.requiresUserDecision) return false;
  return Boolean(
    conflict.calendarEventId
    || conflict.externalEventId
    || isExternalCalendarSource(conflict.sourceType)
  );
}

export function fromConstraintConflict(conflict, detectedAt = new Date().toISOString()) {
  if (!isCalendarSchedulingConflict(conflict)) return null;

  const sourceType = conflict.sourceType || null;
  const provider = conflict.provider || calendarProviderKey(sourceType);
  const bothExternal = Boolean(conflict.bothExternal);
  const eventStartMinutes = Number.isFinite(Number(conflict.eventStartMinutes))
    ? Number(conflict.eventStartMinutes)
    : Number(conflict.startMinutes);
  const eventEndMinutes = Number.isFinite(Number(conflict.eventEndMinutes))
    ? Number(conflict.eventEndMinutes)
    : Number(conflict.endMinutes);
  const commitmentStartMinutes = Number.isFinite(Number(conflict.commitmentStartMinutes))
    ? Number(conflict.commitmentStartMinutes)
    : Number(conflict.startMinutes);
  const commitmentEndMinutes = Number.isFinite(Number(conflict.commitmentEndMinutes))
    ? Number(conflict.commitmentEndMinutes)
    : Number(conflict.endMinutes);

  return {
    id: String(conflict.id),
    kind: bothExternal ? 'external-external' : 'calendar-commitment',
    provider,
    sourceType,
    externalEventId: String(conflict.externalEventId || conflict.calendarEventId || ''),
    commitmentId: stripSegment(conflict.commitmentId),
    eventTitle: String(conflict.eventTitle || 'Calendar event'),
    commitmentTitle: String(conflict.commitmentTitle || 'Commitment'),
    dateKey: conflict.dateKey ? String(conflict.dateKey) : null,
    eventStartMinutes,
    eventEndMinutes,
    commitmentStartMinutes,
    commitmentEndMinutes,
    detectedAt,
    status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED,
    resolution: null,
    resolvedAt: null,
  };
}

export function mergeScheduleConflicts(existing = {}, detected = [], nowIso = new Date().toISOString()) {
  const next = { ...existing };
  const incomingIds = new Set(detected.map((item) => item.id));

  for (const incoming of detected) {
    const previous = existing[incoming.id];
    if (previous?.status === SCHEDULE_CONFLICT_STATUS.RESOLVED
      || previous?.status === SCHEDULE_CONFLICT_STATUS.DISMISSED) {
      next[incoming.id] = {
        ...previous,
        eventTitle: incoming.eventTitle,
        commitmentTitle: incoming.commitmentTitle,
        eventStartMinutes: incoming.eventStartMinutes,
        eventEndMinutes: incoming.eventEndMinutes,
        commitmentStartMinutes: incoming.commitmentStartMinutes,
        commitmentEndMinutes: incoming.commitmentEndMinutes,
      };
      continue;
    }

    next[incoming.id] = {
      ...incoming,
      detectedAt: previous?.detectedAt || incoming.detectedAt || nowIso,
      status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED,
      resolution: previous?.resolution === SCHEDULE_CONFLICT_RESOLUTION.DECIDE_LATER
        ? previous.resolution
        : null,
    };
  }

  for (const [id, record] of Object.entries(existing)) {
    if (incomingIds.has(id)) continue;
    if (record.status !== SCHEDULE_CONFLICT_STATUS.UNRESOLVED) {
      next[id] = record;
      continue;
    }
    if (record.resolution === SCHEDULE_CONFLICT_RESOLUTION.KEEP_COMMITMENT) {
      next[id] = record;
      continue;
    }
    next[id] = {
      ...record,
      status: SCHEDULE_CONFLICT_STATUS.RESOLVED,
      resolution: record.resolution || 'obsolete',
      resolvedAt: record.resolvedAt || nowIso,
    };
  }

  return next;
}

export function unresolvedConflicts(conflicts = {}) {
  return Object.values(conflicts)
    .filter((item) => item?.status === SCHEDULE_CONFLICT_STATUS.UNRESOLVED)
    .sort((a, b) => String(a.detectedAt).localeCompare(String(b.detectedAt)));
}

export function newlyDetectedIds(previous = {}, next = {}) {
  const ids = [];
  for (const [id, record] of Object.entries(next)) {
    if (record?.status !== SCHEDULE_CONFLICT_STATUS.UNRESOLVED) continue;
    const before = previous[id];
    if (!before || before.status !== SCHEDULE_CONFLICT_STATUS.UNRESOLVED) {
      ids.push(id);
    }
  }
  return ids;
}

export function markConflictResolved(conflicts, id, resolution, nowIso = new Date().toISOString()) {
  const current = conflicts[id];
  if (!current) return conflicts;
  return {
    ...conflicts,
    [id]: {
      ...current,
      status: SCHEDULE_CONFLICT_STATUS.RESOLVED,
      resolution,
      resolvedAt: nowIso,
    },
  };
}

export function markDecideLater(conflicts, id) {
  const current = conflicts[id];
  if (!current) return conflicts;
  return {
    ...conflicts,
    [id]: {
      ...current,
      status: SCHEDULE_CONFLICT_STATUS.UNRESOLVED,
      resolution: SCHEDULE_CONFLICT_RESOLUTION.DECIDE_LATER,
    },
  };
}

export function dismissConflictsForProvider(conflicts = {}, provider) {
  const nowIso = new Date().toISOString();
  const next = { ...conflicts };
  Object.entries(conflicts).forEach(([id, record]) => {
    if (record.provider !== provider) return;
    if (record.status !== SCHEDULE_CONFLICT_STATUS.UNRESOLVED) return;
    next[id] = {
      ...record,
      status: SCHEDULE_CONFLICT_STATUS.RESOLVED,
      resolution: SCHEDULE_CONFLICT_RESOLUTION.PROVIDER_DISCONNECTED,
      resolvedAt: nowIso,
    };
  });
  return next;
}

export function conflictTimeLabel(startMinutes, endMinutes) {
  return formatClockRange(startMinutes, endMinutes);
}

export function canRescheduleCommitment(conflict) {
  return conflict?.kind === 'calendar-commitment' && Boolean(conflict.commitmentId);
}

export function commitmentDurationMinutes(conflict) {
  return Number(conflict?.commitmentEndMinutes) - Number(conflict?.commitmentStartMinutes);
}

export function buildChosenPlacement(conflict, dateKey, startMinutes) {
  const duration = commitmentDurationMinutes(conflict);
  const alignedStart = ceilToClockGrid(startMinutes);
  return {
    dateKey: String(dateKey),
    startMinutes: alignedStart,
    endMinutes: alignedStart + duration,
    duration,
  };
}

function isIgnorableChosenOverlap(item) {
  if (item?.kind === 'task') return true;
  const source = String(item?.sourceType ?? '').toLowerCase();
  return source === 'recovery' || source === 'lunch';
}

/**
 * Validate a user-picked commitment time without writing.
 * Tasks and derived recovery are ignored; calendar and other commitments block.
 */
export function validateChosenCommitmentTime({
  conflict,
  dateKey,
  startMinutes,
  weekBlocks = {},
  recurringAnchors = [],
  userBlocks = [],
  excludeIds = [],
}) {
  const placement = buildChosenPlacement(conflict, dateKey, startMinutes);
  if (!(placement.duration > 0) || Number.isNaN(placement.startMinutes)) {
    return { ok: false, reason: 'invalid', placement };
  }

  const day = dayFromDateKey(placement.dateKey);
  const analysis = analyzeTimetableConflicts({
    day,
    startMinutes: placement.startMinutes,
    endMinutes: placement.endMinutes,
    weekBlocks,
    recurringAnchors,
    userBlocks,
    excludeBlockId: stripSegment(conflict.commitmentId),
    excludeIds,
  });

  const blocking = (analysis.conflicts ?? []).filter((item) => !isIgnorableChosenOverlap(item));
  const calendarConflicts = blocking.filter((item) => isExternalCalendarSource(item.sourceType));
  const commitmentConflicts = blocking.filter((item) => !isExternalCalendarSource(item.sourceType));

  if (calendarConflicts.length > 0) {
    return {
      ok: false,
      reason: 'calendar',
      placement,
      analysis: { ...analysis, conflicts: calendarConflicts, canCreateDirectly: false },
    };
  }
  if (commitmentConflicts.length > 0) {
    return {
      ok: false,
      reason: 'commitment',
      placement,
      analysis: {
        ...analysis,
        conflicts: commitmentConflicts,
        canCreateDirectly: false,
        primaryKind: 'commitment',
        proposal: {
          day,
          startMinutes: placement.startMinutes,
          endMinutes: placement.endMinutes,
          title: conflict.commitmentTitle,
        },
      },
    };
  }
  return { ok: true, reason: null, placement, analysis };
}

export async function persistCommitmentOccurrence({
  commitmentId,
  dateKey,
  slot,
  userBlocks = [],
  recurringAnchors = [],
}) {
  const id = stripSegment(commitmentId);
  const updatedAt = new Date().toISOString();
  const anchor = recurringAnchors.find((item) => String(item.id) === id);
  if (anchor) {
    const existingOverrides = anchor.occurrenceOverrides ?? {};
    const occurrenceOverrides = {
      ...existingOverrides,
      [dateKey]: { startMinutes: slot.startMinutes, endMinutes: slot.endMinutes },
    };
    await updateDoc(doc(db, 'recurring_anchors', id), {
      occurrenceOverrides,
      updatedAt,
    });
    return {
      slot,
      recurringAnchor: { id, occurrenceOverrides, updatedAt },
    };
  }

  const block = userBlocks.find((item) => String(item.id) === id);
  if (block) {
    if (block.dateKey || block.eventDate) {
      await updateDoc(doc(db, 'timetable_blocks', id), {
        startMinutes: slot.startMinutes,
        endMinutes: slot.endMinutes,
        updatedAt,
      });
      return {
        slot,
        userBlock: {
          id,
          startMinutes: slot.startMinutes,
          endMinutes: slot.endMinutes,
          updatedAt,
        },
      };
    }
    const existingOverrides = block.occurrenceOverrides ?? {};
    const occurrenceOverrides = {
      ...existingOverrides,
      [dateKey]: { startMinutes: slot.startMinutes, endMinutes: slot.endMinutes },
    };
    await updateDoc(doc(db, 'timetable_blocks', id), {
      occurrenceOverrides,
      updatedAt,
    });
    return {
      slot,
      userBlock: { id, occurrenceOverrides, updatedAt },
    };
  }

  const error = new Error('Could not find the ZenTime commitment to reschedule.');
  error.code = 'conflict/missing-commitment';
  throw error;
}

export async function skipCommitmentOccurrence({
  id,
  dateKey,
  recurringAnchors = [],
  userBlocks = [],
}) {
  const commitmentId = stripSegment(id);
  const updatedAt = new Date().toISOString();
  const anchor = recurringAnchors.find((item) => String(item.id) === commitmentId);
  if (anchor) {
    await updateDoc(doc(db, 'recurring_anchors', commitmentId), {
      skippedDates: arrayUnion(dateKey),
      updatedAt,
    });
    return {
      recurringAnchor: {
        id: commitmentId,
        skippedDates: [...(anchor.skippedDates ?? []), dateKey],
        updatedAt,
      },
    };
  }
  const block = userBlocks.find((item) => String(item.id) === commitmentId);
  if (block) {
    await updateDoc(doc(db, 'timetable_blocks', commitmentId), {
      skippedOccurrences: arrayUnion(dateKey),
      updatedAt,
    });
    return {
      userBlock: {
        id: commitmentId,
        skippedOccurrences: [...(block.skippedOccurrences ?? []), dateKey],
        updatedAt,
      },
    };
  }
  const error = new Error('Could not find the overlapping commitment.');
  error.code = 'conflict/missing-commitment';
  throw error;
}

export async function applyChosenCommitmentTime({
  conflict,
  dateKey,
  startMinutes,
  userBlocks = [],
  recurringAnchors = [],
  weekBlocks = {},
}) {
  const check = validateChosenCommitmentTime({
    conflict,
    dateKey,
    startMinutes,
    weekBlocks,
    recurringAnchors,
    userBlocks,
  });
  if (!check.ok) {
    const error = new Error(
      check.reason === 'calendar'
        ? 'That time still overlaps a calendar event. ZenTime can’t change events in your calendar.'
        : check.reason === 'commitment'
          ? 'That time overlaps another ZenTime commitment.'
          : 'That time isn’t valid.',
    );
    error.code = `conflict/${check.reason || 'invalid'}`;
    error.details = check;
    throw error;
  }
  return persistCommitmentOccurrence({
    commitmentId: conflict.commitmentId,
    dateKey: check.placement.dateKey,
    slot: {
      startMinutes: check.placement.startMinutes,
      endMinutes: check.placement.endMinutes,
    },
    userBlocks,
    recurringAnchors,
  });
}

function dayFromDateKey(dateKey) {
  const [year, month, day] = String(dateKey).split('-').map(Number);
  return new Date(year, month - 1, day).getDay();
}

export async function persistScheduleConflicts(userId, conflicts) {
  if (!userId) return;
  await setDoc(doc(db, 'user_preferences', userId), {
    userId,
    [SCHEDULE_CONFLICTS_FIELD]: conflicts,
  }, { merge: true });
}

export async function clearProviderScheduleConflicts(userId, provider) {
  if (!userId || !provider) return;
  const snapshot = await getDoc(doc(db, 'user_preferences', userId));
  const current = snapshot.exists()
    ? (snapshot.data()?.[SCHEDULE_CONFLICTS_FIELD] ?? {})
    : {};
  await persistScheduleConflicts(userId, dismissConflictsForProvider(current, provider));
}

export async function applyKeepCalendarResolution({
  conflict,
  userBlocks = [],
  recurringAnchors = [],
  weekBlocks = {},
  weekStart,
  executionWindowsByDay,
}) {
  if (!canRescheduleCommitment(conflict)) {
    const error = new Error('This overlap cannot be resolved by moving a ZenTime commitment.');
    error.code = 'conflict/not-movable';
    throw error;
  }

  const commitmentId = stripSegment(conflict.commitmentId);
  const duration = Number(conflict.commitmentEndMinutes) - Number(conflict.commitmentStartMinutes);
  const day = conflict.dateKey ? dayFromDateKey(conflict.dateKey) : null;
  if (!(duration > 0) || day == null) {
    const error = new Error('No alternative time is available for this commitment.');
    error.code = 'conflict/no-slot';
    throw error;
  }

  const slot = findAlternativeSlot({
    day,
    duration,
    weekBlocks,
    executionWindowsByDay,
    weekStart,
    excludeIds: new Set([
      commitmentId,
      conflict.externalEventId,
      conflict.calendarEventId,
    ].filter(Boolean)),
  });

  if (!slot) {
    const error = new Error('No alternative time is available for this commitment.');
    error.code = 'conflict/no-slot';
    throw error;
  }

  return persistCommitmentOccurrence({
    commitmentId,
    dateKey: conflict.dateKey,
    slot,
    userBlocks,
    recurringAnchors,
  });
}
