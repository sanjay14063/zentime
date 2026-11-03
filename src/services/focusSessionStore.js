import { doc, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import {
  FOCUS_SESSION_PHASE,
  FOCUS_SESSION_STATUS,
  clampDurationMs,
  interpretDurationMs,
  localDateKeyForSession,
  shouldPersistSessionOutcome,
} from './focusSessionRecord.js';

export function toFirestoreFocusSession(userId, record) {
  const elapsedMs = clampDurationMs(record.elapsedMs ?? interpretDurationMs(record));
  const configuredDurationMs = clampDurationMs(record.configuredDurationMs ?? record.durationMs);
  const completionTimeKnown = record.completionTimeKnown !== false;
  const writtenAt = Date.now();
  const completedAt = completionTimeKnown ? (record.completedAt ?? writtenAt) : null;
  const startedAt = record.startedAt ?? null;
  const phase = record.phase || record.sessionType || FOCUS_SESSION_PHASE.FOCUS;
  const outcome = record.outcome
    || (record.skipped ? FOCUS_SESSION_STATUS.INTERRUPTED : FOCUS_SESSION_STATUS.COMPLETED);
  const completed = outcome === FOCUS_SESSION_STATUS.COMPLETED && phase === FOCUS_SESSION_PHASE.FOCUS
    ? true
    : outcome === FOCUS_SESSION_STATUS.COMPLETED;
  const localDateKey = completionTimeKnown
    ? record.localDateKey || localDateKeyForSession({ completedAt, createdAt: completedAt, startedAt })
    : null;

  return {
    userId,
    sessionId: record.sessionId,
    phase,
    sessionType: phase,
    status: outcome,
    outcome,
    completed: completed && outcome === FOCUS_SESSION_STATUS.COMPLETED && !record.skipped,
    skipped: Boolean(record.skipped) || outcome === FOCUS_SESSION_STATUS.INTERRUPTED,
    interrupted: outcome === FOCUS_SESSION_STATUS.INTERRUPTED,
    elapsedMs,
    durationMs: elapsedMs,
    configuredDurationMs: configuredDurationMs || elapsedMs,
    duration: Math.max(0, Math.round(elapsedMs / 60_000)),
    actualDurationMinutes: Math.max(0, Math.round(elapsedMs / 60_000)),
    associatedTaskId: record.associatedTaskId || null,
    associatedProjectId: record.associatedProjectId || null,
    taskId: record.associatedTaskId || record.taskId || null,
    projectId: record.associatedProjectId || record.projectId || null,
    startedAt: startedAt ? new Date(startedAt).toISOString() : null,
    completedAt: completedAt == null ? null : new Date(completedAt).toISOString(),
    createdAt: new Date(completedAt ?? writtenAt).toISOString(),
    localDateKey,
    ...(completionTimeKnown ? {} : { completionTimeKnown: false }),
  };
}

/**
 * Idempotent upsert keyed by sessionId so remounts cannot duplicate history.
 */
export async function persistFocusSessionRecord(userId, record) {
  if (!userId || !shouldPersistSessionOutcome(record)) {
    return { ok: false, reason: 'rejected' };
  }

  const payload = toFirestoreFocusSession(userId, record);
  await setDoc(doc(db, 'pomodoro_sessions', record.sessionId), payload, { merge: true });
  return { ok: true, payload };
}
