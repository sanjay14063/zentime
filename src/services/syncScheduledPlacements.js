/**
 * Persist scheduled placement snapshots from the final timeline.
 * Side-effect only — does not alter scheduling output.
 *
 * @module services/syncScheduledPlacements
 */

import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { collectScheduledPlacementsFromTimeline } from './taskExecutionMetadata.js';

const WALL_CLOCK_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/;

function instant(value) {
  const ms = Date.parse(String(value ?? ''));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Same placement regardless of ISO formatting differences.
 *
 * @param {{ scheduledStart?: string|null, scheduledEnd?: string|null }} task
 * @param {{ scheduledStart: string, scheduledEnd: string }} placement
 */
export function isSamePlacement(task, placement) {
  const start = instant(task?.scheduledStart);
  const end = instant(task?.scheduledEnd);
  return start !== null
    && end !== null
    && start === instant(placement?.scheduledStart)
    && end === instant(placement?.scheduledEnd);
}

/**
 * Placements are stored as local wall-clock time (`dateKey` + minutes), so
 * read them back the same way rather than through a timezone conversion.
 * @param {unknown} value
 */
function wallClockSlot(value) {
  const match = WALL_CLOCK_PATTERN.exec(String(value ?? ''));
  if (!match) return null;
  return { dateKey: match[1], minutes: (Number(match[2]) * 60) + Number(match[3]) };
}

/**
 * Whether the task's stored slot now overlaps a commitment in the timeline —
 * the only case in which a move is conflict resolution rather than ordinary
 * re-planning (time passing, other tasks changing, a commitment elsewhere).
 *
 * @param {{ scheduledStart?: string|null, scheduledEnd?: string|null }} task
 * @param {import('../execution/models/ExecutionTimeline.ts').ExecutionTimeline} timeline
 */
export function previousSlotConflictsWithCommitment(task, timeline) {
  const start = wallClockSlot(task?.scheduledStart);
  const end = wallClockSlot(task?.scheduledEnd);
  if (!start || !end || start.dateKey !== end.dateKey || end.minutes <= start.minutes) return false;
  return (timeline?.blocks ?? []).some((block) => (
    block.type === 'COMMITMENT'
    && block.dateKey === start.dateKey
    && block.startMinutes < end.minutes
    && start.minutes < block.endMinutes
  ));
}

/**
 * In-memory snapshot of an automatic reschedule. Used by persistence and tests.
 *
 * @param {object} task
 * @param {{ scheduledStart: string, scheduledEnd: string }} placement
 * @param {{ recordPrevious?: boolean }} [options] Record the previous slot and
 *   `automatic_conflict_resolution`; only true when the old slot was displaced.
 */
export function applyAutomaticPlacementSnapshot(task, placement, { recordPrevious = true } = {}) {
  if (!task || !placement) return task;
  if (isSamePlacement(task, placement)) return task;

  const next = {
    ...task,
    scheduledStart: placement.scheduledStart,
    scheduledEnd: placement.scheduledEnd,
  };

  if (recordPrevious && task.scheduledStart && task.scheduledEnd) {
    next.previousScheduledStart = task.scheduledStart;
    next.previousScheduledEnd = task.scheduledEnd;
    next.scheduleChangeReason = 'automatic_conflict_resolution';
    next.scheduleChangedAt = new Date().toISOString();
  }

  return next;
}

/**
 * @param {object} task
 * @returns {object|null}
 */
export function buildRevertedScheduleFields(task) {
  if (!task?.previousScheduledStart || !task?.previousScheduledEnd) return null;
  return {
    scheduledStart: task.previousScheduledStart,
    scheduledEnd: task.previousScheduledEnd,
    previousScheduledStart: null,
    previousScheduledEnd: null,
    scheduleChangeReason: 'user_revert',
    scheduleChangedAt: new Date().toISOString(),
  };
}

/**
 * Restore a task to the schedule it had before an automatic move.
 *
 * @param {object} task
 * @param {string|null|undefined} userId
 */
export async function revertAutomaticSchedule(task, userId) {
  const fields = buildRevertedScheduleFields(task);
  if (!fields || !userId || !task?.id) return null;
  await updateDoc(doc(db, 'tasks', task.id), {
    ...fields,
    updatedAt: fields.scheduleChangedAt,
  });
  return fields;
}

/**
 * Task updates needed to persist the timeline's placements. Pure.
 *
 * Unchanged placements produce nothing, so running it again after the writes
 * land yields no updates. Conflict-resolution metadata is only attached when
 * the task's previous slot now overlaps a commitment.
 *
 * @param {{
 *   timeline: import('../execution/models/ExecutionTimeline.ts').ExecutionTimeline|null|undefined,
 *   tasks?: Array<{ id: string, scheduledStart?: string|null, scheduledEnd?: string|null, completed?: boolean, status?: string }>,
 * }} params
 * @returns {Array<{ taskId: string, payload: Record<string, string> }>}
 */
export function planScheduledPlacementWrites({ timeline, tasks = [] }) {
  if (!timeline || !tasks.length) return [];

  const placements = collectScheduledPlacementsFromTimeline(timeline);
  if (placements.size === 0) return [];

  const updates = [];
  for (const task of tasks) {
    if (!task?.id) continue;
    if (task.completed || task.status === 'completed') continue;

    const placement = placements.get(task.id);
    if (!placement || isSamePlacement(task, placement)) continue;

    const next = applyAutomaticPlacementSnapshot(task, placement, {
      recordPrevious: previousSlotConflictsWithCommitment(task, timeline),
    });

    const payload = {
      scheduledStart: next.scheduledStart,
      scheduledEnd: next.scheduledEnd,
      updatedAt: next.scheduleChangedAt ?? new Date().toISOString(),
    };
    if (next.previousScheduledStart) {
      payload.previousScheduledStart = next.previousScheduledStart;
      payload.previousScheduledEnd = next.previousScheduledEnd;
      payload.scheduleChangeReason = next.scheduleChangeReason;
      payload.scheduleChangedAt = next.scheduleChangedAt;
    }
    updates.push({ taskId: task.id, payload });
  }
  return updates;
}

/**
 * The diff is computed and every write issued synchronously, and Firestore
 * applies one client's writes in issue order, so a newer sync always lands
 * after an older one. `isStale` stops a superseded sync from issuing at all.
 *
 * @param {Object} params
 * @param {import('../execution/models/ExecutionTimeline.ts').ExecutionTimeline|null|undefined} params.timeline
 * @param {Array<{ id: string, scheduledStart?: string|null, scheduledEnd?: string|null, completed?: boolean, status?: string }>} params.tasks
 * @param {string|null|undefined} params.userId
 * @param {() => boolean} [params.isStale]
 * @returns {Promise<number>} Number of tasks updated
 */
export async function syncScheduledPlacements({ timeline, tasks = [], userId, isStale }) {
  if (!userId) return 0;
  const updates = planScheduledPlacementWrites({ timeline, tasks });
  if (!updates.length || isStale?.()) return 0;

  await Promise.all(updates.map(({ taskId, payload }) => updateDoc(doc(db, 'tasks', taskId), payload)));
  return updates.length;
}
