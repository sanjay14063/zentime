import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import {
  candidateStartsInWindow,
  scoreEnergyAwareWindowPlacement,
  scoreSlotQuality,
} from '../scheduling/slotQuality.js';
import {
  blockDuration,
  canPlace,
  cloneTimeline,
  getCommitmentBlocks,
  getFreeWindows,
  getTaskBlocks,
  rebuildTimeline,
  repositionTaskBlock,
} from './timelineUtils.js';
import { syncRecoveryBlocks } from './recoverySync.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */

/**
 * @typedef {Object} MoveTaskOptions
 * @property {boolean} [preferLargest]
 * @property {boolean} [preferSpread]
 * @property {boolean} [preferEnergyAware]
 * @property {'low'|'medium'|'high'} [taskEnergy]
 * @property {string[]} [peakHourRanges]
 * @property {import('../scheduling/slotQuality.js').EnergyProfile[]} [energyProfiles]
 * @property {number} [workingHoursEnd]
 */

/**
 * @param {ExecutionTimeline} timeline
 * @returns {{ commitments: ExecutionBlock[], tasks: ExecutionBlock[], preserved: ExecutionBlock[] }}
 */
export function partitionBlocks(timeline) {
  return {
    commitments: getCommitmentBlocks(timeline.blocks),
    tasks: getTaskBlocks(timeline.blocks).map((t) => ({ ...t })),
    preserved: timeline.blocks.filter(
      (b) => b.type !== ExecutionBlockType.TASK && b.type !== ExecutionBlockType.COMMITMENT
    ),
  };
}

/**
 * Reassemble a timeline after a pass has moved tasks.
 *
 * Recovery is re-derived here rather than carried over, so a pass cannot leave a
 * break stranded where its session used to be. Passes that have the run's
 * scheduling config to hand should pass it; the rest fall back to the defaults,
 * which only affects the length of intermediate recovery blocks — `optimizeTimeline`
 * re-derives the final timeline with the real config.
 *
 * @param {ExecutionBlock[]} commitments
 * @param {ExecutionBlock[]} tasks
 * @param {ExecutionBlock[]} preserved
 * @param {ExecutionTimeline} template
 * @param {Record<string, unknown>} [schedulingConfig]
 * @returns {ExecutionTimeline}
 */
export function assembleTimeline(commitments, tasks, preserved, template, schedulingConfig) {
  return rebuildTimeline(
    template,
    syncRecoveryBlocks([...commitments, ...tasks, ...preserved], schedulingConfig)
  );
}

/**
 * Score a candidate placement for energy-aware window selection.
 *
 * @param {ExecutionBlock} candidate
 * @param {MoveTaskOptions} options
 */
function scoreMoveCandidate(candidate, options) {
  const slotQuality = scoreSlotQuality(
    {
      startMinutes: candidate.startMinutes,
      endMinutes: candidate.endMinutes,
      dateKey: candidate.dateKey,
    },
    {
      peakHourRanges: options.peakHourRanges ?? [],
      energyProfiles: options.energyProfiles ?? [],
      executionWindowProfiles: options.executionWindowProfiles ?? [],
      workingHoursEnd: options.workingHoursEnd ?? 1200,
      dateKey: candidate.dateKey,
    }
  );

  return scoreEnergyAwareWindowPlacement({
    windowIndex: 0,
    windowSize: candidate.endMinutes - candidate.startMinutes,
    windowPlannedMinutes: 0,
    duration: candidate.endMinutes - candidate.startMinutes,
    totalWindows: 1,
    tasksInDay: 1,
    startMinutes: candidate.startMinutes,
    endMinutes: candidate.endMinutes,
    segmentEnergy: options.taskEnergy ?? 'medium',
    slotQuality,
    spreadScore: 50,
  });
}

/**
 * Try moving a task to another day, optionally preferring energy-aware windows.
 *
 * @param {ExecutionBlock} task
 * @param {string} targetDateKey
 * @param {ExecutionBlock[]} commitments
 * @param {ExecutionBlock[]} tasks
 * @param {MoveTaskOptions} [options]
 * @returns {ExecutionBlock|null}
 */
export function tryMoveTaskToDay(task, targetDateKey, commitments, tasks, options = {}) {
  if (task.isLocked) return null;

  const duration = blockDuration(task);
  const minGap = options.minGapMinutes ?? 0;
  const occupied = [
    ...commitments.filter((b) => b.dateKey === targetDateKey),
    ...tasks.filter((t) => t.id !== task.id && t.dateKey === targetDateKey),
  ];
  let windows = getFreeWindows(targetDateKey, occupied);
  windows = [...windows].sort((a, b) => {
    const sizeA = a.endMinutes - a.startMinutes;
    const sizeB = b.endMinutes - b.startMinutes;
    if (options.preferLargest) return sizeB - sizeA;
    if (options.preferSpread) {
      const midA = (a.startMinutes + a.endMinutes) / 2;
      const midB = (b.startMinutes + b.endMinutes) / 2;
      return midB - midA;
    }
    return sizeA - sizeB;
  });

  const useEnergyAware = options.preferEnergyAware
    || (options.peakHourRanges?.length ?? 0) > 0
    || (options.energyProfiles?.length ?? 0) > 0
    || (options.executionWindowProfiles?.length ?? 0) > 0;

  /** @type {ExecutionBlock|null} */
  let bestCandidate = null;
  let bestScore = -1;

  for (const window of windows) {
    if (window.endMinutes - window.startMinutes < duration) continue;

    const startOptions = useEnergyAware
      ? candidateStartsInWindow(window, duration, options.peakHourRanges ?? [])
      : [window.startMinutes];

    for (const startMinutes of startOptions) {
      const candidate = repositionTaskBlock(task, targetDateKey, startMinutes);
      const allOccupied = [
        ...commitments,
        ...tasks.filter((t) => t.id !== task.id),
      ];
      if (!canPlace(allOccupied, candidate, minGap)) continue;

      if (!useEnergyAware) {
        return candidate;
      }

      const score = scoreMoveCandidate(candidate, options);
      if (score > bestScore) {
        bestScore = score;
        bestCandidate = candidate;
      }
    }
  }

  return bestCandidate;
}

/**
 * Repack tasks on a day in the given order using free windows.
 *
 * @param {string} dateKey
 * @param {ExecutionBlock[]} orderedTasks
 * @param {ExecutionBlock[]} commitments
 * @param {ExecutionBlock[]} allTasks
 * @param {number} [minGapMinutes=0] Recovery to keep between consecutive tasks
 * @returns {ExecutionBlock[]|null} repositioned tasks or null if repack failed
 */
export function repackDayTasks(dateKey, orderedTasks, commitments, allTasks, minGapMinutes = 0) {
  const otherDayBlocks = [
    ...commitments.filter((b) => b.dateKey === dateKey),
    ...allTasks.filter((b) => b.dateKey === dateKey && !orderedTasks.some((t) => t.id === b.id)),
  ];
  const windows = getFreeWindows(dateKey, otherDayBlocks);
  /** @type {ExecutionBlock[]} */
  const placed = [];
  let windowIdx = 0;
  let cursor = windows[0]?.startMinutes ?? null;

  for (const task of orderedTasks) {
    const duration = blockDuration(task);
    let positioned = null;

    while (windowIdx < windows.length) {
      const window = windows[windowIdx];
      const start = Math.max(window.startMinutes, cursor ?? window.startMinutes);
      if (window.endMinutes - start >= duration) {
        const candidate = repositionTaskBlock(task, dateKey, start);
        const occupied = [
          ...commitments,
          ...allTasks.filter((t) => t.id !== task.id && t.dateKey === dateKey),
          ...placed,
        ];
        if (canPlace(occupied, candidate, minGapMinutes)) {
          positioned = candidate;
          cursor = candidate.endMinutes + minGapMinutes;
          break;
        }
      }
      windowIdx += 1;
      cursor = windows[windowIdx]?.startMinutes ?? null;
    }

    if (!positioned) return null;
    placed.push(positioned);
  }

  return placed;
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {ExecutionBlock[]} newTasks
 * @returns {ExecutionTimeline}
 */
export function replaceTasks(timeline, newTasks) {
  const { commitments, preserved } = partitionBlocks(timeline);
  return assembleTimeline(commitments, newTasks, preserved, timeline);
}

/**
 * @param {ExecutionTimeline} timeline
 * @returns {ExecutionTimeline}
 */
export function cloneForPass(timeline) {
  return cloneTimeline(timeline);
}
