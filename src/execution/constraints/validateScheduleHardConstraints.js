/**
 * Validate that a schedule satisfies all HARD constraints.
 *
 * Architecture: scheduler → valid schedule → optimizer searches among valid
 * schedules only. EES (soft objectives) ranks candidates.
 *
 * @module constraints/validateScheduleHardConstraints
 */

import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { rangesOverlapMinutes } from '../scheduling/utils.js';
import { isBlockBeforePlanningStart } from '../scheduling/planningHorizon.js';
import { HARD_CONSTRAINT_CODES } from './hardConstraintCodes.js';
import {
  dailyTaskMinutes,
  getCommitmentBlocks,
  getTaskBlocks,
} from '../optimization/timelineUtils.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('./hardConstraints.ts').HardConstraintValidationResult} HardConstraintValidationResult */
/** @typedef {import('./hardConstraints.ts').HardConstraintViolation} HardConstraintViolation */

/**
 * @typedef {Object} ValidateHardConstraintsOptions
 * @property {ExecutionTimeline} [commitmentReference] Baseline — commitments must match exactly
 * @property {ExecutionTimeline} [lockedReference] Blocks with isLocked must not move
 * @property {Map<string, import('../optimization/buildTaskContext.js').TaskContextEntry>} [taskContext]
 */

/**
 * @param {string} code
 * @param {string} message
 * @param {Partial<HardConstraintViolation>} [extra]
 * @returns {HardConstraintViolation}
 */
function violation(code, message, extra = {}) {
  return { code, message, ...extra };
}

/**
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @returns {number}
 */
function placementSortKey(block) {
  const dateNum = block.dateKey.replace(/-/g, '');
  return Number(dateNum) * 10000 + block.startMinutes;
}

/**
 * @param {ExecutionTimeline} schedule
 * @param {ExecutionContext} context
 * @param {ValidateHardConstraintsOptions} [options]
 * @returns {HardConstraintValidationResult}
 */
export function validateScheduleHardConstraints(schedule, context, options = {}) {
  /** @type {HardConstraintViolation[]} */
  const violations = [];
  const { workingHours, dailyMaxMinutes } = context.constraints;
  const taskBlocks = getTaskBlocks(schedule.blocks);
  const taskById = new Map(context.tasks.map((t) => [t.id, t]));

  if (options.commitmentReference) {
    const refCommitments = getCommitmentBlocks(options.commitmentReference.blocks);
    const schedCommitments = getCommitmentBlocks(schedule.blocks);

    for (const ref of refCommitments) {
      const match = schedCommitments.find((c) => c.id === ref.id);
      if (!match) {
        violations.push(violation(
          HARD_CONSTRAINT_CODES.COMMITMENT_MISSING,
          `Commitment "${ref.title ?? ref.id}" missing from schedule`,
          { blockId: ref.id, dateKey: ref.dateKey }
        ));
        continue;
      }
      if (
        match.dateKey !== ref.dateKey ||
        match.startMinutes !== ref.startMinutes ||
        match.endMinutes !== ref.endMinutes
      ) {
        violations.push(violation(
          HARD_CONSTRAINT_CODES.COMMITMENT_MODIFIED,
          `Commitment "${ref.title ?? ref.id}" was moved or resized`,
          { blockId: ref.id, dateKey: ref.dateKey }
        ));
      }
    }
  }

  const solidBlocks = schedule.blocks.filter((b) => b.type !== ExecutionBlockType.BUFFER);
  for (let i = 0; i < solidBlocks.length; i += 1) {
    for (let j = i + 1; j < solidBlocks.length; j += 1) {
      const a = solidBlocks[i];
      const b = solidBlocks[j];
      if (a.dateKey !== b.dateKey) continue;
      if (rangesOverlapMinutes(a, b)) {
        violations.push(violation(
          HARD_CONSTRAINT_CODES.BLOCK_OVERLAP,
          `Blocks overlap on ${a.dateKey}`,
          { blockId: a.id, dateKey: a.dateKey }
        ));
        break;
      }
    }
  }

  for (const block of taskBlocks) {
    if (context.planningStart && isBlockBeforePlanningStart(block, context.planningStart)) {
      violations.push(violation(
        HARD_CONSTRAINT_CODES.SCHEDULED_IN_PAST,
        `Task "${block.title ?? block.taskId}" scheduled before planning start`,
        { taskId: block.taskId ?? undefined, blockId: block.id, dateKey: block.dateKey }
      ));
      continue;
    }

    if (block.dateKey < context.currentDate) {
      violations.push(violation(
        HARD_CONSTRAINT_CODES.SCHEDULED_IN_PAST,
        `Task "${block.title ?? block.taskId}" scheduled on past date ${block.dateKey}`,
        { taskId: block.taskId ?? undefined, blockId: block.id, dateKey: block.dateKey }
      ));
    } else if (
      block.dateKey === context.currentDate &&
      block.startMinutes < context.currentTimeMinutes
    ) {
      violations.push(violation(
        HARD_CONSTRAINT_CODES.SCHEDULED_IN_PAST,
        `Task "${block.title ?? block.taskId}" starts before current time`,
        { taskId: block.taskId ?? undefined, blockId: block.id, dateKey: block.dateKey }
      ));
    }
  }

  // Only scheduler-placed work is bound by working hours. Commitments are
  // external obligations (an overnight sleep block legitimately sits outside
  // them), and buffers/breaks trail the task they follow.
  for (const block of taskBlocks) {
    if (
      block.startMinutes < workingHours.startMinutes ||
      block.endMinutes > workingHours.endMinutes
    ) {
      violations.push(violation(
        HARD_CONSTRAINT_CODES.OUTSIDE_WORKING_HOURS,
        `Task "${block.title ?? block.taskId}" outside working hours on ${block.dateKey}`,
        { taskId: block.taskId ?? undefined, blockId: block.id, dateKey: block.dateKey }
      ));
    }
  }

  const dailyMax = dailyMaxMinutes ?? (workingHours.endMinutes - workingHours.startMinutes);
  for (const [dateKey, minutes] of dailyTaskMinutes(schedule).entries()) {
    if (minutes > dailyMax) {
      violations.push(violation(
        HARD_CONSTRAINT_CODES.DAILY_MAX_EXCEEDED,
        `Daily work ${minutes}m exceeds maximum ${dailyMax}m on ${dateKey}`,
        { dateKey }
      ));
    }
  }

  /** @type {Map<string, number>} */
  const placementOrder = new Map();
  const ordered = [...taskBlocks].sort((a, b) => placementSortKey(a) - placementSortKey(b));
  ordered.forEach((block, index) => {
    if (block.taskId) placementOrder.set(block.taskId, index);
  });

  for (const block of taskBlocks) {
    if (!block.taskId) continue;
    const task = taskById.get(block.taskId);
    const ctx = options.taskContext?.get(block.taskId);
    const deps = task?.dependsOn ?? ctx?.dependsOn ?? [];

    for (const depId of deps) {
      const depOrder = placementOrder.get(depId);
      const selfOrder = placementOrder.get(block.taskId);
      if (depOrder === undefined || selfOrder === undefined) continue;
      if (depOrder > selfOrder) {
        violations.push(violation(
          HARD_CONSTRAINT_CODES.DEPENDENCY_ORDER,
          `Task "${block.title ?? block.taskId}" scheduled before dependency ${depId}`,
          { taskId: block.taskId, blockId: block.id, dateKey: block.dateKey }
        ));
      }
    }
  }

  for (const block of taskBlocks) {
    if (!block.taskId) continue;
    const task = taskById.get(block.taskId);
    const ctx = options.taskContext?.get(block.taskId);

    const earliestDate = task?.earliestStartDate ?? ctx?.earliestStartDate ?? null;
    const latestDate = task?.latestFinishDate ?? ctx?.latestFinishDate ?? null;
    const earliestMin = task?.earliestStartMinutes ?? ctx?.earliestStartMinutes ?? null;
    const latestMin = task?.latestFinishMinutes ?? ctx?.latestFinishMinutes ?? null;

    if (earliestDate && block.dateKey < earliestDate) {
      violations.push(violation(
        HARD_CONSTRAINT_CODES.TIME_WINDOW,
        `Task "${block.title ?? block.taskId}" before earliest start ${earliestDate}`,
        { taskId: block.taskId, blockId: block.id, dateKey: block.dateKey }
      ));
    }
    if (latestDate && block.dateKey > latestDate) {
      violations.push(violation(
        HARD_CONSTRAINT_CODES.TIME_WINDOW,
        `Task "${block.title ?? block.taskId}" after latest finish ${latestDate}`,
        { taskId: block.taskId, blockId: block.id, dateKey: block.dateKey }
      ));
    }
    if (earliestMin != null && block.startMinutes < earliestMin) {
      violations.push(violation(
        HARD_CONSTRAINT_CODES.TIME_WINDOW,
        `Task "${block.title ?? block.taskId}" starts before earliest allowed time`,
        { taskId: block.taskId, blockId: block.id, dateKey: block.dateKey }
      ));
    }
    if (latestMin != null && block.endMinutes > latestMin) {
      violations.push(violation(
        HARD_CONSTRAINT_CODES.TIME_WINDOW,
        `Task "${block.title ?? block.taskId}" ends after latest allowed time`,
        { taskId: block.taskId, blockId: block.id, dateKey: block.dateKey }
      ));
    }
  }

  if (options.lockedReference) {
    const refLocked = getTaskBlocks(options.lockedReference.blocks).filter((b) => b.isLocked);
    for (const ref of refLocked) {
      const match = taskBlocks.find((t) => t.id === ref.id || t.taskId === ref.taskId);
      if (
        !match ||
        match.dateKey !== ref.dateKey ||
        match.startMinutes !== ref.startMinutes ||
        match.endMinutes !== ref.endMinutes
      ) {
        violations.push(violation(
          HARD_CONSTRAINT_CODES.LOCKED_BLOCK_MOVED,
          `Locked block "${ref.title ?? ref.taskId}" was repositioned`,
          { taskId: ref.taskId ?? undefined, blockId: ref.id, dateKey: ref.dateKey }
        ));
      }
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

/**
 * @param {HardConstraintValidationResult} result
 * @returns {boolean}
 */
export function isScheduleValid(result) {
  return result.valid;
}
