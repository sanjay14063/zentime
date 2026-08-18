import { resolveSchedulingConfig } from '../../config/schedulingConfig.js';
import { splitIntoWorkSegments, resolveMaxChunkMinutes } from '../heuristics.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */
/** @typedef {import('../heuristics.js').WorkSegment} WorkSegment */

/**
 * Pass 4b — Expand tasks into work segments.
 *
 * A task longer than one deep-work session is split so it can span sessions
 * (with recovery between), which is why the chunk size comes from the session
 * config rather than a local constant.
 *
 * @param {ExecutionContext} context
 * @param {{ schedulableTasks: ExecutionTask[] }} state
 * @param {Array<{ task: ExecutionTask, score: { total: number } }>} [scoredTasks]
 * @returns {{ workSegments: WorkSegment[], state: { workSegments: WorkSegment[] } }}
 */
export function prepareWorkSegments(context, state, scoredTasks = []) {
  const config = resolveSchedulingConfig(context.schedulingConfig);
  const deepMax = config.session.kinds.deep?.maxMinutes ?? 90;
  const focusedMax = config.session.kinds.focused?.maxMinutes ?? 75;
  const maxChunkMinutes = Math.max(deepMax, focusedMax);

  const scoreById = new Map(scoredTasks.map(({ task, score }) => [task.id, score.total]));

  /** @type {WorkSegment[]} */
  const workSegments = [];

  const grid = {
    minMinutes: config.fill.minTaskMinutes,
    granularityMinutes: config.fill.granularityMinutes,
  };

  for (const task of state.schedulableTasks) {
    const maxChunk = resolveMaxChunkMinutes(task, maxChunkMinutes, config);
    for (const segment of splitIntoWorkSegments(task, maxChunk, grid)) {
      workSegments.push({
        ...segment,
        priorityScore: scoreById.get(task.id) ?? 50,
      });
    }
  }

  workSegments.sort((a, b) => {
    const scoreDiff = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const durDiff = a.duration - b.duration;
    if (durDiff !== 0) return durDiff;
    const segDiff = a.segmentIndex - b.segmentIndex;
    if (segDiff !== 0) return segDiff;
    return String(a.task.id).localeCompare(String(b.task.id));
  });

  return { workSegments, state: { workSegments } };
}
