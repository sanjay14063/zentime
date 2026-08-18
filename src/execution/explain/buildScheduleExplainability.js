/**
 * Build the explainability bundle for a schedule run.
 *
 * This is the LAST stage of the pipeline:
 *
 *   ExecutionContext → Validation → Scoring → Initial placement →
 *   Optimization → final ExecutionBlocks → explanations → UI
 *
 * Placement facts are derived from the final timeline, never captured during
 * initial placement, so the debug panel always describes the schedule the user
 * actually sees. If the optimizer moves a task, its explanation is rebuilt from
 * the task's new position automatically.
 *
 * @module explain/buildScheduleExplainability
 */

import { scoreTasks } from '../priority/scoreTask.js';
import { buildTaskContext } from '../optimization/buildTaskContext.js';
import { derivePlacementsFromTimeline } from './derivePlacements.js';
import { deriveSessionSummary } from './deriveSessionSummary.js';
import { formatExecutionWindowDebug } from '../input/deriveExecutionWindow.js';
import {
  resolveDurationSource,
  resolveDurationConfidence,
  formatDurationSource,
  formatDurationConfidence,
} from './durationSource.js';
import {
  factorsFromPriorityScore,
  factorsFromPlacement,
  buildSummaryFromFactors,
  factorMessages,
  factorCodes,
} from './reasons.js';
import { buildMovementFactors, mergeMovementFactors } from './movementFactors.js';
import { deriveTaskScheduleDebug } from './deriveTaskScheduleDebug.js';
import { deriveUnscheduledDiagnostics } from './deriveUnscheduledDiagnostics.js';
import { deriveUnusedWindowDiagnostics } from './deriveUnusedWindowDiagnostics.js';
import { formatPlanningMinutes } from '../scheduling/planningHorizon.js';
import { normalizeExecutionIntensity } from '../config/executionIntensityProfiles.js';

/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/ScheduleExplainability.ts').ScheduleExplainability} ScheduleExplainability */
/** @typedef {import('../models/TaskScheduleExplanation.ts').TaskScheduleExplanation} TaskScheduleExplanation */
/** @typedef {import('../models/ExecutionExplanation.ts').ExecutionExplanation} ExecutionExplanation */
/** @typedef {import('./placementFactors.js').PlacementRecord} PlacementRecord */
/** @typedef {import('../models/TaskPriorityScore.ts').TaskPriorityScore} TaskPriorityScore */
/** @typedef {import('../optimization/optimizeTimeline.js').OptimizationResult} OptimizationResult */

/**
 * @param {string} prefix
 * @param {string} taskId
 * @param {number} index
 * @returns {string}
 */
function explanationId(prefix, taskId, index = 0) {
  return `exp-${prefix}-${taskId}-${index}`;
}

/**
 * @param {import('../models/ExecutionTask.ts').ExecutionTask} task
 * @param {TaskPriorityScore} [score]
 * @returns {TaskScheduleExplanation}
 */
function durationFields(task) {
  const source = resolveDurationSource(task);
  const confidence = resolveDurationConfidence(task);
  return {
    durationSource: source,
    durationConfidence: confidence,
    durationMinutes: task.estimatedMinutes,
  };
}

/**
 * @param {import('../models/ExecutionTask.ts').ExecutionTask} task
 * @param {TaskPriorityScore} [score]
 * @returns {TaskScheduleExplanation}
 */
function buildBlockedExplanation(task, score) {
  return {
    taskId: task.id,
    title: task.title,
    status: task.isBlocked ? 'blocked' : 'deferred',
    schedulingReasons: [],
    schedulingReasonCodes: [],
    summary: task.blockedReason || 'Blocked — cannot schedule yet.',
    scoreBreakdown: score,
    confidence: score?.confidence ?? 0.35,
    blockedReason: task.blockedReason || task.blockedByTitle
      ? `Blocked by ${task.blockedByTitle || 'another task'}.`
      : 'Dependencies or project order not satisfied.',
    ...durationFields(task),
    explanations: [{
      id: explanationId('blocked', task.id),
      code: 'task.blocked',
      message: task.blockedReason || `Blocked by ${task.blockedByTitle || 'previous task'}.`,
      severity: 'warning',
      taskId: task.id,
      dimension: 'dependencies',
    }],
  };
}

/**
 * @param {ExecutionContext} context
 * @param {import('../models/ExecutionTask.ts').ExecutionTask} task
 * @param {TaskPriorityScore} [score]
 * @returns {TaskScheduleExplanation}
 */
function buildUnscheduledExplanation(context, task, score, timeline) {
  const priorityFactors = score ? factorsFromPriorityScore(score, context, task) : [];
  const diagnostics = timeline
    ? deriveUnscheduledDiagnostics({ task, context, timeline })
    : null;

  if (!(task.estimatedMinutes > 0)) {
    return {
      taskId: task.id,
      title: task.title,
      status: 'needs_duration',
      schedulingReasons: ['Task needs a valid duration before scheduling'],
      schedulingReasonCodes: ['needs_duration'],
      summary: 'Needs a valid duration before scheduling.',
      scoreBreakdown: score,
      confidence: score?.confidence ?? 0.35,
      ...durationFields(task),
      explanations: [{
        id: explanationId('needs_duration', task.id),
        code: 'task.needs_duration',
        message: 'Task needs a valid duration before scheduling.',
        severity: 'warning',
        taskId: task.id,
        dimension: 'duration',
      }],
    };
  }

  const reasons = [
    ...factorMessages(priorityFactors),
    diagnostics?.summary ?? 'No valid window within the planning horizon',
  ];

  /** @type {import('../models/ExecutionExplanation.ts').ExecutionExplanation[]} */
  const explanations = [{
    id: explanationId('unscheduled', task.id),
    code: diagnostics?.primaryReason?.code ?? 'task.unscheduled',
    message: diagnostics?.summary ?? 'No valid window within the planning horizon.',
    severity: 'warning',
    taskId: task.id,
    dimension: diagnostics?.primaryReason?.type === 'HARD' ? 'capacity' : 'placement',
  }];

  if (diagnostics?.candidates?.length) {
    for (const candidate of diagnostics.candidates.slice(0, 8)) {
      explanations.push({
        id: explanationId('candidate', task.id, explanations.length),
        code: candidate.feasible ? 'candidate.feasible' : `candidate.${(candidate.rejectionType ?? 'hard').toLowerCase()}`,
        message: candidate.feasible
          ? `${candidate.windowStartLabel}–${candidate.windowEndLabel}: feasible (${candidate.reason ?? 'ok'})`
          : `${candidate.windowStartLabel}–${candidate.windowEndLabel}: REJECTED — ${candidate.reason}`,
        severity: candidate.feasible ? 'decision' : 'warning',
        taskId: task.id,
        dimension: 'placement',
      });
    }
  }

  return {
    taskId: task.id,
    title: task.title,
    status: 'unscheduled',
    schedulingReasons: reasons,
    schedulingReasonCodes: [
      ...factorCodes(priorityFactors),
      diagnostics?.primaryReason?.code ?? 'horizon_exhausted',
    ],
    summary: diagnostics?.summary ?? 'No valid window within the planning horizon.',
    scoreBreakdown: score,
    confidence: score?.confidence ?? 0.35,
    ...durationFields(task),
    unscheduledDebug: diagnostics ?? undefined,
    explanations,
  };
}

/**
 * @param {ExecutionContext} context
 * @param {PlacementRecord} placement Derived from the FINAL timeline
 * @param {TaskPriorityScore} [score]
 * @param {import('../models/ExecutionTask.ts').ExecutionTask} task
 * @returns {TaskScheduleExplanation}
 */
function buildScheduledExplanation(context, placement, score, task) {
  const durationSource = resolveDurationSource(task);
  const durationConfidence = resolveDurationConfidence(task);
  const priorityFactors = score ? factorsFromPriorityScore(score, context, task) : [];
  const placementFactors = factorsFromPlacement(placement, context);
  const allFactors = [...priorityFactors, ...placementFactors];
  const uniqueMessages = [...new Set(factorMessages(allFactors))];

  /** @type {ExecutionExplanation[]} */
  const explanations = allFactors.map((factor, index) => ({
    id: explanationId('sched', task.id, index),
    code: factor.code,
    message: factor.message,
    severity: 'decision',
    taskId: task.id,
    blockId: placement.blockId,
    dimension: 'placement',
  }));

  explanations.push({
    id: explanationId('duration', task.id),
    code: `duration.${durationSource.toLowerCase()}`,
    message: `${formatDurationSource(durationSource)} (${formatDurationConfidence(durationConfidence)} confidence)`,
    severity: 'info',
    taskId: task.id,
    dimension: 'duration',
    metadata: {
      minutes: task.estimatedMinutes,
      confidence: durationConfidence,
    },
  });

  if (score) {
    explanations.push({
      id: explanationId('score', task.id),
      code: 'priority.score',
      message: score.explanation,
      severity: 'info',
      taskId: task.id,
      dimension: 'priority',
      metadata: { total: score.total, confidence: score.confidence },
    });
  }

  return {
    taskId: task.id,
    blockId: placement.blockId,
    title: task.title,
    status: 'scheduled',
    schedulingReasons: uniqueMessages,
    schedulingReasonCodes: factorCodes(allFactors),
    summary: buildSummaryFromFactors(allFactors),
    scoreBreakdown: score,
    confidence: score?.confidence ?? 0.35,
    durationSource,
    durationConfidence,
    durationMinutes: placement.duration,
    placement: {
      dateKey: placement.dateKey,
      startMinutes: placement.startMinutes,
      endMinutes: placement.endMinutes,
      windowMinutes: placement.windowMinutes,
      windowStartMinutes: placement.windowStartMinutes,
      windowEndMinutes: placement.windowEndMinutes,
      segmentIndex: placement.segmentIndex,
      segmentTotal: placement.segmentTotal,
      slotQuality: placement.slotQuality,
      previousBlock: placement.previousBlock ?? null,
      nextBlock: placement.nextBlock ?? null,
      factors: allFactors,
    },
    explanations,
  };
}

/**
 * Build the full explainability bundle for a schedule run.
 *
 * @param {{
 *   context: ExecutionContext,
 *   timeline: ExecutionTimeline,
 *   unscheduledTasks?: import('../models/ExecutionTask.ts').ExecutionTask[],
 *   deferredTasks?: import('../models/ExecutionTask.ts').ExecutionTask[],
 *   tasksNeedingDuration?: import('../models/ExecutionTask.ts').ExecutionTask[],
 *   scoredTasks?: Array<{ task: import('../models/ExecutionTask.ts').ExecutionTask, score: TaskPriorityScore }>,
 *   optimization?: OptimizationResult | null,
 *   engineVersion?: string,
 * }} input
 * @returns {ScheduleExplainability}
 */
export function buildScheduleExplainability(input) {
  const {
    context,
    timeline,
    unscheduledTasks = [],
    deferredTasks = [],
    tasksNeedingDuration = [],
    scoredTasks = scoreTasks(context),
    optimization = null,
    engineVersion = '1.0.0',
  } = input;

  const scoreByTaskId = new Map(scoredTasks.map(({ task, score }) => [task.id, score]));
  const taskById = new Map(context.tasks.map((t) => [t.id, t]));

  // Every scheduled explanation is rebuilt from the final timeline, so an
  // optimizer move automatically regenerates the task's reasons.
  const placements = derivePlacementsFromTimeline(timeline, context);

  const movementFactors = optimization?.baselineTimeline
    ? buildMovementFactors(
      optimization.baselineTimeline,
      timeline,
      buildTaskContext(context.tasks),
      optimization.decisions ?? [],
      context.currentDate
    )
    : null;

  const sessions = deriveSessionSummary(timeline, context);

  const unusedWindows = deriveUnusedWindowDiagnostics({
    context,
    timeline,
    unscheduledTasks,
  });

  /** @type {ScheduleExplainability['optimization']} */
  let optimizationSummary;
  if (optimization) {
    optimizationSummary = {
      objective: optimization.score.objective ?? 'maximum_sustainable_execution',
      objectiveLabel: optimization.score.objectiveLabel ?? 'Expected Execution',
      strategy: optimization.strategy,
      originalScore: optimization.originalScore,
      selectedScore: optimization.score.total,
      candidateCount: optimization.candidateCount,
      iterations: optimization.iterations ?? 0,
      decisions: (optimization.rankings ?? []).map((entry) => ({
        strategy: entry.strategy,
        score: entry.score,
        selected: entry.score === optimization.score.total,
      })),
      heuristicDecisions: (optimization.decisions ?? []).map((d) => ({
        pass: d.pass,
        iteration: d.iteration,
        scoreBefore: d.scoreBefore,
        scoreAfter: d.scoreAfter,
        reasons: d.reasons,
      })),
    };
  }

  /** @type {Record<string, TaskScheduleExplanation>} */
  const taskExplanations = {};

  for (const placement of placements) {
    const task = taskById.get(placement.taskId);
    if (!task) continue;

    const score = scoreByTaskId.get(task.id);
    let explanation = buildScheduledExplanation(context, placement, score, task);

    const factors = movementFactors?.get(`${task.id}:${placement.blockId}`)
      ?? movementFactors?.get(task.id);
    if (factors?.length) {
      explanation = mergeMovementFactors(explanation, factors);
    }

    explanation.debug = deriveTaskScheduleDebug({
      task,
      placement,
      context,
      timeline,
      priorityScore: score,
      sessions,
      optimizerFactors: factors ?? [],
      baselineTimeline: optimization?.baselineTimeline ?? null,
      optimization: optimizationSummary ?? null,
    });

    taskExplanations[`${task.id}:${placement.blockId}`] = explanation;
    if (!taskExplanations[task.id]) {
      taskExplanations[task.id] = explanation;
    }
  }

  for (const task of context.tasks) {
    if (task.status === 'completed') continue;
    if (taskExplanations[task.id]) continue;

    const score = scoreByTaskId.get(task.id);

    if (task.isBlocked || deferredTasks.some((t) => t.id === task.id)) {
      taskExplanations[task.id] = buildBlockedExplanation(task, score);
      continue;
    }

    if (tasksNeedingDuration.some((t) => t.id === task.id) || !(task.estimatedMinutes > 0)) {
      taskExplanations[task.id] = buildUnscheduledExplanation(context, task, score, timeline);
      continue;
    }

    if (unscheduledTasks.some((t) => t.id === task.id)) {
      taskExplanations[task.id] = buildUnscheduledExplanation(context, task, score, timeline);
    }
  }

  const validation = context.validation ?? {
    valid: true,
    errors: [],
    warnings: [],
    passes: [],
  };

  const executionIntensity = normalizeExecutionIntensity(
    context.settings?.executionIntensity
      ?? context.schedulingConfig?.executionIntensity?.level,
  );

  return {
    taskExplanations,
    validation,
    priorityScores: scoredTasks.map(({ task, score }) => ({
      taskId: task.id,
      title: task.title,
      score,
    })),
    timeline,
    placements,
    sessions,
    optimization: optimizationSummary,
    debug: {
      context,
      temporal: {
        currentTime: context.currentDateTime
          ? `${context.currentDateTime.dateKey} ${formatPlanningMinutes(context.currentDateTime.minutes)}`
          : undefined,
        planningStart: context.planningStart
          ? `${context.planningStart.dateKey} ${formatPlanningMinutes(context.planningStart.minutes)}`
          : undefined,
        planningEnd: context.planningEnd
          ? `${context.planningEnd.dateKey} ${formatPlanningMinutes(context.planningEnd.minutes)}`
          : undefined,
        pastFreeTimeRemovedMinutes: context.planningDiagnostics?.pastFreeTimeRemovedMinutes ?? 0,
        trimmedFreeSlots: context.planningDiagnostics?.trimmedFreeSlots ?? [],
        rescheduledPastTasks: context.planningDiagnostics?.rescheduledPastTasks ?? 0,
      },
      executionWindowsByDay: context.executionWindowsByDay
        ? Object.fromEntries(
          [...context.executionWindowsByDay.entries()].map(([dateKey, window]) => [
            dateKey,
            {
              ...window,
              labels: formatExecutionWindowDebug(window),
            },
          ])
        )
        : undefined,
      generatedAt: new Date().toISOString(),
      engineVersion,
      executionIntensity,
      executionIntensityLabel: `Execution intensity: ${executionIntensity}`,
      unusedWindows,
    },
  };
}

/**
 * Lookup explanation for a task or block.
 *
 * @param {ScheduleExplainability} explainability
 * @param {string} taskId
 * @param {string} [blockId]
 * @returns {TaskScheduleExplanation | undefined}
 */
export function getTaskExplanation(explainability, taskId, blockId) {
  if (blockId && explainability.taskExplanations[`${taskId}:${blockId}`]) {
    return explainability.taskExplanations[`${taskId}:${blockId}`];
  }
  return explainability.taskExplanations[taskId];
}

/**
 * @param {TaskScheduleExplanation | undefined} explanation
 * @returns {string}
 */
export function formatSchedulingWhy(explanation) {
  if (!explanation) return 'Scheduled for sustainable focus.';
  if (explanation.status === 'blocked') return explanation.blockedReason || explanation.summary;
  return explanation.summary;
}
