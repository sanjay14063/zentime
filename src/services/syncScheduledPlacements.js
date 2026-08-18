/**
 * Persist scheduled placement snapshots from the final timeline.
 * Side-effect only — does not alter scheduling output.
 *
 * @module services/syncScheduledPlacements
 */

import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { collectScheduledPlacementsFromTimeline } from './taskExecutionMetadata.js';

/**
 * @param {Object} params
 * @param {import('../execution/models/ExecutionTimeline.ts').ExecutionTimeline|null|undefined} params.timeline
 * @param {Array<{ id: string, scheduledStart?: string|null, scheduledEnd?: string|null, completed?: boolean, status?: string }>} params.tasks
 * @param {string|null|undefined} params.userId
 * @returns {Promise<number>} Number of tasks updated
 */
export async function syncScheduledPlacements({ timeline, tasks = [], userId }) {
  if (!timeline || !userId || !tasks.length) return 0;

  const placements = collectScheduledPlacementsFromTimeline(timeline);
  if (placements.size === 0) return 0;

  /** @type {Promise<void>[]} */
  const writes = [];

  for (const task of tasks) {
    if (!task?.id) continue;
    if (task.completed || task.status === 'completed') continue;

    const placement = placements.get(task.id);
    if (!placement) continue;

    if (
      task.scheduledStart === placement.scheduledStart
      && task.scheduledEnd === placement.scheduledEnd
    ) {
      continue;
    }

    writes.push(updateDoc(doc(db, 'tasks', task.id), {
      scheduledStart: placement.scheduledStart,
      scheduledEnd: placement.scheduledEnd,
      updatedAt: new Date().toISOString(),
    }));
  }

  if (!writes.length) return 0;
  await Promise.all(writes);
  return writes.length;
}
