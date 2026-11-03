/**
 * Day compaction — the move that fixes a badly shaped day.
 *
 * Every other pass reasons about individual tasks: which day should this task be
 * on, which task should open the day, is this task too long. None of them can fix
 * the faults {@link ./dayShape.js} measures, because those are properties of the
 * day as a whole — a four-hour hole in the middle of it, a single short task
 * marooned between two empty stretches, work pushed against both ends with
 * nothing in between.
 *
 * This pass closes them the only way they can be closed: by pulling later
 * sessions back toward the earlier work, rigidly, so a session's internal
 * batching survives the move. Whether the result is actually better is not
 * decided here — the candidate goes through the same Expected Execution gate as
 * every other pass, so compaction that would cost more in energy alignment than
 * it gains in density is simply rejected.
 *
 * @module optimization/dayCompaction
 */

import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import {
  groupBlocksIntoSessions,
  sessionGapMinutes,
} from '../scheduling/sessions/groupSessions.js';
import { CLOCK_GRANULARITY_MINUTES, ceilToClockGrid } from '../scheduling/utils.js';
import { computeScheduleShape, schedulableDayStart } from './dayShape.js';
import { assembleTimeline, partitionBlocks } from './passUtils.js';
import { formatDayName } from './plannerHeuristics.js';
import { canPlace, getFreeWindows, repositionTaskBlock } from './timelineUtils.js';

/** @typedef {import('../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('./buildTaskContext.js').TaskContextEntry} TaskContextEntry */
/** @typedef {import('./dayShape.ts').DayShape} DayShape */

const DEFAULT_WORKING_HOURS = { startMinutes: 480, endMinutes: 1200 };

/**
 * @param {number} minutes
 * @returns {string}
 */
function formatDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins}m`;
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
}

/**
 * Is this day's shape worth trying to compact?
 *
 * @param {DayShape} shape
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} config
 * @returns {string|null} The fault to report, or null when the day is fine
 */
function faultOf(shape, config) {
  if (!shape.hasWork || shape.sessionCount === 0) return null;

  const hole = shape.idleGaps.find((gap) => gap.excessMinutes > 0);
  if (hole) return `${formatDuration(hole.minutes)} gap`;

  if (shape.isolatedSessionCount > 0) return 'isolated work';
  if (shape.edgeClustered && !shape.edgeClusteringForced) return 'work only at the day’s edges';
  // `couldFitMoreWork` alone never fired when all the work was already on this
  // day, so a 14:40 start on an empty morning was never treated as a fault.
  if (
    (shape.couldFitMoreWork || shape.firstSessionCouldStartEarlier)
    && shape.leadingIdleMinutes > config.day.maxIdleGapMinutes
  ) {
    return `${formatDuration(shape.leadingIdleMinutes)} late start`;
  }

  return null;
}

/**
 * Pull a day's sessions back toward the earliest work, keeping each session
 * rigid and leaving a break between them.
 *
 * @param {Object} params
 * @param {string} params.dateKey
 * @param {ExecutionBlock[]} params.commitments
 * @param {ExecutionBlock[]} params.tasks All task blocks; mutated in place on success
 * @param {number} params.dayStart
 * @param {number} params.dayEnd
 * @param {number} params.minGapMinutes
 * @param {number} params.sessionGapMinutes
 * @param {number} params.stepMinutes
 * @param {boolean} params.allowFirstSession
 * @param {number} params.keepGapUpToMinutes A gap no longer than this is a real
 *   break and is preserved when the session before it moves
 * @param {Map<string, TaskContextEntry>} [params.taskContext]
 * @returns {number} minutes of idle time removed
 */
function compactDay({
  dateKey,
  commitments,
  tasks,
  dayStart,
  dayEnd,
  minGapMinutes,
  sessionGapMinutes: maxSessionGap,
  stepMinutes,
  allowFirstSession,
  keepGapUpToMinutes,
  taskContext = new Map(),
}) {
  const dayTasks = tasks
    .filter((t) => t.dateKey === dateKey)
    .sort((a, b) => a.startMinutes - b.startMinutes);

  const sessions = groupBlocksIntoSessions(dayTasks, maxSessionGap);
  let removed = 0;
  let previousEnd = null;
  let previousOriginalEnd = null;

  for (const [index, session] of sessions.entries()) {
    const isFirst = index === 0;
    const originalGap = previousOriginalEnd == null ? null : session.startMinutes - previousOriginalEnd;
    previousOriginalEnd = session.endMinutes;

    if (session.blocks.some((b) => b.isLocked)) {
      previousEnd = session.endMinutes;
      continue;
    }

    // A recovery-sized gap travels with the session; only a hole collapses to
    // the micro break. Collapsing every gap would delete earned recovery, and
    // widening a short transition would push the rest of the day later.
    const keepGap = originalGap != null && originalGap <= keepGapUpToMinutes
      ? originalGap
      : minGapMinutes;

    // Task-level earliest-start windows are hard constraints.
    const notBefore = session.blocks.reduce((latest, block) => {
      const earliest = taskContext.get(block.taskId ?? '')?.earliestStartMinutes;
      return Number.isFinite(earliest)
        ? Math.max(latest, earliest - (block.startMinutes - session.startMinutes))
        : latest;
    }, -Infinity);

    const earliestAllowed = Math.max(
      notBefore,
      isFirst
        ? (allowFirstSession ? dayStart : session.startMinutes)
        : previousEnd + keepGap
    );

    if (earliestAllowed >= session.startMinutes) {
      previousEnd = session.endMinutes;
      continue;
    }

    // Blocks outside this session hold their ground; the session slides left
    // until it either reaches the earliest allowed start or hits one of them.
    const occupied = [
      ...commitments,
      ...tasks.filter((t) => !session.blocks.some((b) => b.id === t.id)),
    ];
    const span = session.endMinutes - session.startMinutes;
    const windows = getFreeWindows(
      dateKey,
      occupied.filter((b) => b.dateKey === dateKey),
      dayStart,
      dayEnd
    );

    // Repositioning mints a new block id, so the original is kept alongside it to
    // find the entry being replaced.
    /** @type {Array<{ from: string, to: ExecutionBlock }>|null} */
    let bestShift = null;
    let bestStart = session.startMinutes;

    // Candidate starts come from the day's free geometry, so the session lands
    // flush against whatever was in its way rather than on an arbitrary grid.
    for (const window of windows) {
      if (bestShift) break;

      const from = ceilToClockGrid(Math.max(window.startMinutes, earliestAllowed, dayStart), stepMinutes);
      const until = Math.min(window.endMinutes - span, session.startMinutes - 1);

      for (let start = from; start <= until; start += stepMinutes) {
        const delta = session.startMinutes - start;
        const shifted = session.blocks.map((block) => ({
          from: block.id,
          to: repositionTaskBlock(block, block.dateKey, block.startMinutes - delta),
        }));
        if (shifted.some(({ to }) => !canPlace(occupied, to, Math.min(minGapMinutes, keepGap)))) continue;

        bestShift = shifted;
        bestStart = start;
        break;
      }
    }

    if (!bestShift) {
      previousEnd = session.endMinutes;
      continue;
    }

    for (const { from, to } of bestShift) {
      const idx = tasks.findIndex((t) => t.id === from);
      if (idx >= 0) tasks[idx] = to;
    }

    removed += session.startMinutes - bestStart;
    previousEnd = session.endMinutes - (session.startMinutes - bestStart);
  }

  return removed;
}

/**
 * Compact days whose shape has an avoidable fault.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @param {ExecutionContext} [executionContext]
 * @returns {{ timeline: ExecutionTimeline, changed: boolean, reasons: string[] }}
 */
export function passDayCompaction(timeline, taskContext, executionContext) {
  const config = resolveSchedulingConfig(executionContext?.schedulingConfig);
  const workingHours = executionContext?.constraints?.workingHours ?? DEFAULT_WORKING_HOURS;
  const { commitments, tasks, preserved } = partitionBlocks(timeline);

  const shape = computeScheduleShape(timeline, { taskContext, executionContext });
  const gap = sessionGapMinutes(config);

  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  for (const day of shape.days) {
    const fault = faultOf(day, config);
    if (!fault) continue;

    const removed = compactDay({
      dateKey: day.dateKey,
      commitments,
      tasks,
      dayStart: schedulableDayStart(day.dateKey, executionContext, workingHours.startMinutes),
      dayEnd: workingHours.endMinutes,
      minGapMinutes: config.recovery.micro.minMinutes,
      sessionGapMinutes: gap,
      stepMinutes: Math.max(CLOCK_GRANULARITY_MINUTES, config.fill.granularityMinutes),
      allowFirstSession: day.leadingIdleMinutes > config.day.maxIdleGapMinutes,
      keepGapUpToMinutes: config.recovery.long.maxMinutes,
      taskContext,
    });

    if (removed <= 0) continue;

    changed = true;
    reasons.push(
      `Pulled ${formatDayName(day.dateKey)}’s later work forward to close ${fault} — ${formatDuration(removed)} of dead time removed`
    );
  }

  return {
    timeline: changed
      ? assembleTimeline(commitments, tasks, preserved, timeline, executionContext?.schedulingConfig)
      : timeline,
    changed,
    reasons,
  };
}
