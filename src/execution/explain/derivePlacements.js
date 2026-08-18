/**
 * Derive placement records from a FINAL ExecutionTimeline.
 *
 * Explanations must describe the schedule the user actually sees, so every
 * placement fact — start time, day, enclosing free window, neighbouring blocks,
 * slot quality — is recomputed from the optimized timeline rather than captured
 * during initial placement.
 *
 * @module explain/derivePlacements
 */

import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { computeDailyCapacityProfile } from '../scheduling/dailyCapacity.js';
import { resolveTaskEnergy, scoreDayPlacement } from '../scheduling/heuristics.js';
import { groupBlocksIntoSessions } from '../scheduling/sessions/groupSessions.js';
import { isPeakAlignedPlacement, scoreSlotQuality } from '../scheduling/slotQuality.js';
import { carveFreeWindows, clippedMinutes, horizonDateKeys } from '../scheduling/utils.js';

/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('./placementFactors.js').PlacementRecord} PlacementRecord */

/**
 * @param {ExecutionBlock} block
 * @returns {{ id: string, type: string, title: string|null, startMinutes: number, endMinutes: number }}
 */
function neighborOf(block) {
  return {
    id: block.id,
    type: block.type,
    title: block.title ?? null,
    startMinutes: block.startMinutes,
    endMinutes: block.endMinutes,
  };
}

/**
 * Free window (working hours minus commitments) that encloses a block.
 *
 * @param {Array<{ startMinutes: number, endMinutes: number }>} windows
 * @param {ExecutionBlock} block
 * @returns {{ startMinutes: number, endMinutes: number }}
 */
function enclosingWindow(windows, block) {
  const match = windows.find(
    (w) => block.startMinutes >= w.startMinutes && block.endMinutes <= w.endMinutes
  ) ?? windows.find(
    (w) => block.startMinutes < w.endMinutes && w.startMinutes < block.endMinutes
  );

  return match ?? { startMinutes: block.startMinutes, endMinutes: block.endMinutes };
}

/**
 * Recover the day's work sessions from the final timeline.
 *
 * Re-exported so explanation code reads sessions the same way the optimizer
 * scores them.
 *
 * @param {ExecutionBlock[]} dayTaskBlocks Sorted by start time
 * @param {number} maxGapMinutes Largest gap still considered "same session"
 * @returns {Array<{ blocks: ExecutionBlock[], startMinutes: number, endMinutes: number }>}
 */
export function deriveSessionsFromDay(dayTaskBlocks, maxGapMinutes) {
  return groupBlocksIntoSessions(dayTaskBlocks, maxGapMinutes);
}

/**
 * Build placement records for every task block on the final timeline.
 *
 * @param {ExecutionTimeline} timeline Final, post-optimization timeline
 * @param {ExecutionContext} context
 * @returns {PlacementRecord[]}
 */
export function derivePlacementsFromTimeline(timeline, context) {
  const { workingHours, peakHourRanges } = context.constraints;
  const dateKeys = horizonDateKeys(timeline.planFromDate, timeline.horizonDays);
  const config = resolveSchedulingConfig(context.schedulingConfig);

  const slotOptions = {
    peakHourRanges: peakHourRanges ?? [],
    energyProfiles: context.preferences.energyProfiles ?? [],
    executionWindowProfiles: context.preferences.executionWindowProfiles ?? [],
    workingHoursEnd: workingHours.endMinutes,
  };

  const taskById = new Map(context.tasks.map((t) => [t.id, t]));

  const allTaskBlocks = timeline.blocks
    .filter((b) => b.type === ExecutionBlockType.TASK && b.taskId)
    .sort((a, b) => {
      const dateDiff = a.dateKey.localeCompare(b.dateKey);
      if (dateDiff !== 0) return dateDiff;
      return a.startMinutes - b.startMinutes;
    });

  /** @type {Map<string, ExecutionBlock[]>} */
  const blocksByTask = new Map();
  for (const block of allTaskBlocks) {
    const list = blocksByTask.get(block.taskId) ?? [];
    list.push(block);
    blocksByTask.set(block.taskId, list);
  }

  /** @type {PlacementRecord[]} */
  const placements = [];

  for (const dateKey of dateKeys) {
    const dayBlocks = timeline.blocks
      .filter((b) => b.dateKey === dateKey)
      .sort((a, b) => a.startMinutes - b.startMinutes);

    const commitments = dayBlocks.filter((b) => b.type === ExecutionBlockType.COMMITMENT);
    const dayTaskBlocks = dayBlocks.filter(
      (b) => b.type === ExecutionBlockType.TASK && b.taskId
    );
    if (dayTaskBlocks.length === 0) continue;

    const windows = carveFreeWindows(
      dateKey,
      commitments,
      workingHours.startMinutes,
      workingHours.endMinutes
    );

    // Neighbours are the blocks the user sees adjacent on the rendered day.
    const solidBlocks = dayBlocks.filter((b) => b.type !== ExecutionBlockType.BUFFER);

    const dayPlannedMinutes = dayTaskBlocks.reduce(
      (sum, b) => sum + (b.endMinutes - b.startMinutes),
      0
    );
    const commitmentMinutes = clippedMinutes(
      commitments,
      workingHours.startMinutes,
      workingHours.endMinutes
    );
    const availableMinutes = windows.reduce(
      (sum, w) => sum + (w.endMinutes - w.startMinutes),
      0
    );
    const capacityProfile = computeDailyCapacityProfile({
      availableMinutes,
      commitmentMinutes,
      plannedMinutes: dayPlannedMinutes,
      dateKey,
    });

    const dayProjects = new Set(
      dayTaskBlocks.map((b) => b.projectId ?? taskById.get(b.taskId)?.projectId ?? null)
    );

    // Blocks running back to back (allowing only a token gap) form one session.
    const daySessions = deriveSessionsFromDay(
      dayTaskBlocks,
      Math.max(0, config.recovery.minEmittedMinutes - 1)
    );
    /** @type {Map<string, typeof daySessions[number]>} */
    const sessionByBlockId = new Map();
    for (const session of daySessions) {
      for (const b of session.blocks) sessionByBlockId.set(b.id, session);
    }

    for (const block of dayTaskBlocks) {
      const task = taskById.get(block.taskId);
      if (!task) continue;

      const energy = resolveTaskEnergy(task);
      const window = enclosingWindow(windows, block);
      const duration = block.endMinutes - block.startMinutes;

      const solidIndex = solidBlocks.indexOf(block);
      const previous = solidIndex > 0 ? solidBlocks[solidIndex - 1] : null;
      const next = solidIndex >= 0 && solidIndex < solidBlocks.length - 1
        ? solidBlocks[solidIndex + 1]
        : null;

      const previousTaskBlock = [...dayTaskBlocks]
        .filter((b) => b.endMinutes <= block.startMinutes)
        .pop() ?? null;
      const previousEnergy = previousTaskBlock
        ? resolveTaskEnergy(taskById.get(previousTaskBlock.taskId) ?? task)
        : null;

      const siblings = blocksByTask.get(block.taskId) ?? [block];
      const segmentIndex = Math.max(0, siblings.indexOf(block));

      const slotQuality = scoreSlotQuality(
        { startMinutes: block.startMinutes, endMinutes: block.endMinutes, dateKey },
        { ...slotOptions, dateKey }
      );

      const session = sessionByBlockId.get(block.id);
      const sessionKind = block.sessionKind;
      const kindLabel = sessionKind
        ? config.session.kinds[sessionKind]?.label
        : undefined;

      placements.push({
        sessionId: session
          ? `${dateKey}-${session.startMinutes}`
          : undefined,
        sessionKind,
        sessionLabel: kindLabel,
        sessionStartMinutes: session?.startMinutes,
        sessionEndMinutes: session?.endMinutes,
        positionInSession: session ? session.blocks.indexOf(block) + 1 : undefined,
        sessionTaskCount: session?.blocks.length,
        sessionPeers: session
          ? session.blocks
            .filter((b) => b.id !== block.id)
            .map((b) => b.title ?? taskById.get(b.taskId)?.title ?? 'another task')
          : [],
        blockId: block.id,
        taskId: block.taskId,
        dateKey,
        startMinutes: block.startMinutes,
        endMinutes: block.endMinutes,
        duration,
        windowMinutes: window.endMinutes - window.startMinutes,
        windowStartMinutes: window.startMinutes,
        windowEndMinutes: window.endMinutes,
        segmentIndex,
        segmentTotal: siblings.length,
        energy,
        forcedToday:
          dateKey === context.currentDate &&
          dayPlannedMinutes > capacityProfile.sustainableFocusCapacity,
        energyAlternation: Boolean(previousEnergy && previousEnergy !== energy),
        projectMix: dayProjects.size > 1,
        slotQuality,
        peakAligned: isPeakAlignedPlacement(energy, slotQuality),
        previousBlock: previous ? neighborOf(previous) : null,
        nextBlock: next ? neighborOf(next) : null,
        dayPlannedMinutes,
        dayCapacityMinutes: capacityProfile.sustainableFocusCapacity,
        dayScore: scoreDayPlacement({
          dateKey,
          currentDate: context.currentDate,
          plannedMinutes: dayPlannedMinutes - duration,
          capacityMinutes: capacityProfile.sustainableFocusCapacity,
          hardCeilingMinutes: capacityProfile.hardCeiling,
          projectsOnDay: dayProjects,
          segmentProjectId: task.projectId,
          lastEnergy: previousEnergy,
          segmentEnergy: energy,
          dayIndex: dateKeys.indexOf(dateKey),
        }),
      });
    }
  }

  return placements;
}
