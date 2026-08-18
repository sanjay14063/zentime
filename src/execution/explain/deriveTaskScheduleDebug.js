/**
 * Rich per-task scheduling debug derived from the FINAL optimized timeline.
 *
 * Re-scores alternative slots against the day's actual free geometry so every
 * explanation matches what the user sees — never stale initial-placement data.
 *
 * @module explain/deriveTaskScheduleDebug
 */

import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { scoreTaskEnergyFit, scoreSlotQuality } from '../scheduling/slotQuality.js';
import {
  enumerateSessionStarts,
  scoreSessionPlacement,
} from '../scheduling/sessions/scoreSessionPlacement.js';
import { carveFreeWindows } from '../scheduling/utils.js';
import { formatDayName } from '../optimization/plannerHeuristics.js';
import {
  formatDurationConfidence,
  formatDurationSource,
  resolveDurationConfidence,
  resolveDurationSource,
} from './durationSource.js';

/** @typedef {import('./placementFactors.js').PlacementRecord} PlacementRecord */
/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/TaskPriorityScore.ts').TaskPriorityScore} TaskPriorityScore */
/** @typedef {import('./deriveSessionSummary.js').SessionSummaryEntry} SessionSummaryEntry */
/** @typedef {import('../models/TaskScheduleExplanation.ts').SchedulingFactor} SchedulingFactor */

/**
 * @param {number} minutes
 * @returns {string}
 */
function formatClock(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * @param {SessionSummaryEntry[]} sessions
 * @param {string} taskId
 * @param {string} [blockId]
 * @returns {SessionSummaryEntry|null}
 */
function sessionForTask(sessions, taskId) {
  return sessions.find((session) => session.taskIds.includes(taskId)) ?? null;
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {string} dateKey
 * @param {string} excludeBlockId
 * @param {ExecutionContext} context
 * @returns {Array<{ startMinutes: number, endMinutes: number }>}
 */
function freeWindowsWithoutBlock(timeline, dateKey, excludeBlockId, context) {
  const { workingHours } = context.constraints;
  const dayBlocks = timeline.blocks.filter(
    (b) => b.dateKey === dateKey && b.id !== excludeBlockId
  );
  const commitments = dayBlocks.filter((b) => b.type === ExecutionBlockType.COMMITMENT);
  return carveFreeWindows(
    dateKey,
    commitments,
    workingHours.startMinutes,
    workingHours.endMinutes
  );
}

/**
 * @param {Object} params
 * @param {PlacementRecord} params.placement
 * @param {ExecutionTimeline} params.timeline
 * @param {ExecutionContext} params.context
 * @param {number} [params.limit=5]
 * @returns {Array<{ dateKey: string, startMinutes: string, endMinutes: string, score: number, chosen: boolean, rejectReason?: string, breakdown: Record<string, number> }>}
 */
export function deriveAlternativeSlots({
  placement,
  timeline,
  context,
  limit = 5,
}) {
  const config = resolveSchedulingConfig(context.schedulingConfig);
  const duration = placement.duration;
  const slotOptions = {
    peakHourRanges: context.constraints.peakHourRanges ?? [],
    energyProfiles: context.preferences.energyProfiles ?? [],
    executionWindowProfiles: context.preferences.executionWindowProfiles ?? [],
    workingHoursEnd: context.constraints.workingHours.endMinutes,
    dateKey: placement.dateKey,
  };

  const windows = freeWindowsWithoutBlock(
    timeline,
    placement.dateKey,
    placement.blockId,
    context
  );

  /** @type {Array<{ dateKey: string, startMinutes: number, endMinutes: number, score: number, chosen: boolean, rejectReason?: string, breakdown: Record<string, number> }>} */
  const candidates = [];

  for (const window of windows) {
    if (window.endMinutes - window.startMinutes < duration) continue;

    const starts = enumerateSessionStarts({
      window: { dateKey: placement.dateKey, ...window },
      config,
      peakRanges: [],
      minSpanMinutes: duration,
    });

    for (const startMinutes of starts) {
      if (startMinutes + duration > window.endMinutes) continue;

      const slotQuality = scoreSlotQuality(
        { startMinutes, endMinutes: startMinutes + duration, dateKey: placement.dateKey },
        slotOptions
      );
      const energyFit = scoreTaskEnergyFit(placement.energy, slotQuality);
      const scored = scoreSessionPlacement({
        window: { dateKey: placement.dateKey, ...window },
        startMinutes,
        sessionMinutes: duration,
        slotQuality,
        energyFit,
        config,
        poolMinutes: duration,
        remainingCapacity: duration,
      });

      const chosen = startMinutes === placement.startMinutes
        && placement.dateKey === placement.dateKey;

      candidates.push({
        dateKey: placement.dateKey,
        startMinutes,
        endMinutes: startMinutes + duration,
        score: scored.total,
        chosen,
        rejectReason: chosen ? undefined : 'lower_score',
        breakdown: {
          quality: scored.quality,
          density: scored.density,
          flexibility: scored.flexibility,
          gap: scored.gap,
        },
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const top = candidates.slice(0, limit);
  const chosenIdx = candidates.findIndex((c) => c.chosen);
  if (chosenIdx >= limit && candidates[chosenIdx]) {
    top[top.length - 1] = { ...candidates[chosenIdx], rejectReason: undefined };
  }

  return top.map((c) => ({
    ...c,
    startLabel: formatClock(c.startMinutes),
    endLabel: formatClock(c.endMinutes),
    rejectReason: c.chosen
      ? undefined
      : c.rejectReason ?? `Score ${c.score.toFixed(1)} vs chosen ${placement.startMinutes === c.startMinutes ? '—' : 'higher'}`,
  }));
}

/**
 * @param {Object} params
 * @param {PlacementRecord} params.placement
 * @param {SessionSummaryEntry|null} params.session
 * @param {import('../models/SchedulingConfig.ts').SchedulingConfig} params.config
 * @returns {string[]}
 */
function recoveryConstraints({ placement, session, config }) {
  /** @type {string[]} */
  const lines = [];
  const micro = config.recovery.micro.minMinutes;

  lines.push(`At least ${micro} minutes between separate work sessions.`);

  if (session?.recovery) {
    lines.push(
      `${session.recovery.kind} recovery (${session.recovery.minutes} min) follows this session before the next work block.`
    );
  } else {
    lines.push('No recovery block after this session — either nothing follows or the gap was too short to book one.');
  }

  if (placement.nextBlock?.type === ExecutionBlockType.BUFFER
    || placement.nextBlock?.type === ExecutionBlockType.BREAK) {
    lines.push(`Neighbouring block "${placement.nextBlock.title ?? placement.nextBlock.type}" sits immediately after at ${formatClock(placement.nextBlock.startMinutes)}.`);
  }

  return lines;
}

/**
 * @param {number} chosenScore
 * @param {Array<{ score: number, chosen?: boolean }>} alternatives
 * @param {number} [slotQuality=50]
 * @param {number} [priorityConfidence=0.5]
 * @returns {number} 0–1
 */
export function computePlacementConfidence(
  chosenScore,
  alternatives,
  slotQuality = 50,
  priorityConfidence = 0.5
) {
  const others = alternatives.filter((a) => !a.chosen).map((a) => a.score);
  const bestOther = others.length > 0 ? Math.max(...others) : 0;
  const margin = Math.max(0, chosenScore - bestOther);
  const marginFactor = Math.min(1, margin / 15);
  const slotFactor = slotQuality / 100;
  return clamp01(priorityConfidence * 0.35 + slotFactor * 0.35 + marginFactor * 0.30);
}

/**
 * @param {number} value
 * @returns {number}
 */
function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

/**
 * @param {Object} params
 * @param {PlacementRecord} params.placement
 * @param {ExecutionContext} params.context
 * @param {ExecutionTimeline} params.timeline
 * @param {TaskPriorityScore} [params.priorityScore]
 * @param {SessionSummaryEntry[]} [params.sessions]
 * @param {SchedulingFactor[]} [params.optimizerFactors]
 * @param {ExecutionTimeline|null} [params.baselineTimeline]
 * @param {import('../models/ScheduleExplainability.ts').ScheduleExplainability['optimization']} [params.optimization]
 * @returns {import('../models/TaskScheduleExplanation.ts').TaskScheduleDebug}
 */
export function deriveTaskScheduleDebug({
  task,
  placement,
  context,
  timeline,
  priorityScore,
  sessions = [],
  optimizerFactors = [],
  baselineTimeline = null,
  optimization = null,
}) {
  const config = resolveSchedulingConfig(context.schedulingConfig);
  const session = sessionForTask(sessions, placement.taskId)
    ?? (placement.sessionId ? sessions.find((s) =>
      s.startMinutes === placement.sessionStartMinutes
      && s.dateKey === placement.dateKey
    ) : null);

  const alternatives = deriveAlternativeSlots({ placement, timeline, context });
  const chosen = alternatives.find((a) => a.chosen) ?? alternatives[0];
  const chosenScore = chosen?.score ?? 0;

  const baselineBlock = baselineTimeline?.blocks.find(
    (b) => b.taskId === placement.taskId
  ) ?? null;

  const optimizerChanged = baselineBlock != null && (
    baselineBlock.dateKey !== placement.dateKey
    || baselineBlock.startMinutes !== placement.startMinutes
  );

  /** @type {import('../models/TaskScheduleExplanation.ts').TaskScheduleDebug} */
  return {
    finalScore: {
      priority: priorityScore?.total ?? null,
      priorityConfidence: priorityScore?.confidence ?? null,
      timelineExecutionScore: optimization?.selectedScore ?? null,
      placementScore: chosenScore,
      slotQuality: placement.slotQuality ?? null,
    },
    session: session ? {
      kind: session.kind,
      label: session.label,
      startMinutes: session.startMinutes,
      endMinutes: session.endMinutes,
      startLabel: formatClock(session.startMinutes),
      endLabel: formatClock(session.endMinutes),
      positionInSession: placement.positionInSession ?? null,
      taskCount: session.taskIds.length,
      peers: placement.sessionPeers ?? session.titles.filter((t) => t !== placement.taskId),
      recoveryAfter: session.recovery,
    } : {
      kind: placement.sessionKind ?? null,
      label: placement.sessionLabel ?? null,
      startMinutes: placement.sessionStartMinutes ?? placement.startMinutes,
      endMinutes: placement.sessionEndMinutes ?? placement.endMinutes,
      startLabel: formatClock(placement.sessionStartMinutes ?? placement.startMinutes),
      endLabel: formatClock(placement.sessionEndMinutes ?? placement.endMinutes),
      positionInSession: placement.positionInSession ?? null,
      taskCount: placement.sessionTaskCount ?? 1,
      peers: placement.sessionPeers ?? [],
      recoveryAfter: null,
    },
    whyDay: [
      `${formatDayName(placement.dateKey)} had ${placement.dayPlannedMinutes ?? '—'} min planned of ${placement.dayCapacityMinutes ?? '—'} min sustainable capacity (day score ${Math.round(placement.dayScore ?? 0)}).`,
      placement.forcedToday
        ? 'Scheduled today because it is due or overdue.'
        : 'Chosen as the best day in the planning horizon for this workload.',
    ],
    whyTime: [
      `Final slot ${formatClock(placement.startMinutes)}–${formatClock(placement.endMinutes)} inside a ${placement.windowMinutes}-minute free window (${formatClock(placement.windowStartMinutes ?? placement.startMinutes)}–${formatClock(placement.windowEndMinutes ?? placement.endMinutes)}).`,
      placement.peakAligned
        ? 'Energy level matches a peak-quality window.'
        : placement.slotQuality != null && placement.slotQuality >= 55
          ? `Slot quality ${Math.round(placement.slotQuality)}/100 — usable focus window.`
          : 'Lower-energy window — appropriate for lighter work.',
      placement.previousBlock
        ? `Follows ${placement.previousBlock.title ?? placement.previousBlock.type} ending ${formatClock(placement.previousBlock.endMinutes)}.`
        : 'Opens the working day or follows a commitment.',
      placement.nextBlock
        ? `Before ${placement.nextBlock.title ?? placement.nextBlock.type} at ${formatClock(placement.nextBlock.startMinutes)}.`
        : null,
    ].filter(Boolean),
    alternatives,
    rejected: alternatives
      .filter((a) => !a.chosen)
      .map((a) => ({
        label: `${formatDayName(a.dateKey)} ${a.startLabel}–${a.endLabel}`,
        score: a.score,
        reason: `Score ${a.score.toFixed(1)} — ${a.breakdown.gap < 70 ? 'would leave more idle gap' : 'lower overall fit'} than chosen slot (${chosenScore.toFixed(1)}).`,
      })),
    optimizer: {
      changed: optimizerChanged,
      baseline: baselineBlock ? {
        dateKey: baselineBlock.dateKey,
        startMinutes: baselineBlock.startMinutes,
        endMinutes: baselineBlock.endMinutes,
        startLabel: formatClock(baselineBlock.startMinutes),
      } : null,
      final: {
        dateKey: placement.dateKey,
        startMinutes: placement.startMinutes,
        endMinutes: placement.endMinutes,
        startLabel: formatClock(placement.startMinutes),
      },
      adjustments: optimizerFactors.map((f) => f.message),
      globalPasses: optimization?.heuristicDecisions?.map(
        (d) => `${d.pass} (iter ${d.iteration}): ${d.scoreBefore?.toFixed?.(1) ?? '?'} → ${d.scoreAfter?.toFixed?.(1) ?? '?'}`
      ) ?? [],
    },
    recoveryConstraints: recoveryConstraints({ placement, session, config }),
    confidence: computePlacementConfidence(
      chosenScore,
      alternatives,
      placement.slotQuality ?? 50,
      priorityScore?.confidence ?? 0.5
    ),
    duration: {
      minutes: placement.duration,
      minMinutes: task.estimatedMinMinutes ?? placement.duration,
      maxMinutes: task.estimatedMaxMinutes ?? placement.duration,
      rangeLabel: task.estimatedMinMinutes != null && task.estimatedMaxMinutes != null
        && task.estimatedMinMinutes !== task.estimatedMaxMinutes
        ? `${task.estimatedMinMinutes}–${task.estimatedMaxMinutes} min`
        : `${placement.duration} min`,
      chosenMinutes: placement.duration,
      source: resolveDurationSource(task),
      sourceLabel: formatDurationSource(resolveDurationSource(task)),
      confidence: resolveDurationConfidence(task),
      confidenceLabel: formatDurationConfidence(resolveDurationConfidence(task)),
      reasoning: task.durationReasoning ?? [],
    },
  };
}
