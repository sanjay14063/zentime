/**
 * Determines which execution assistant prompt to show, if any.
 *
 * @module services/executionAssistantEngine
 */

import {
  assistantBlockKey,
  isAssistantDismissed,
  isAssistantSnoozed,
  upcomingRemindersEnabled,
} from './executionAssistantStorage.js';

/** @typedef {'start'|'upcoming'|'late'} AssistantPromptType */

/**
 * @typedef {Object} AssistantPrompt
 * @property {AssistantPromptType} type
 * @property {Object} block
 * @property {string} blockKey
 * @property {number} [minutesUntil]
 * @property {number} [minutesLate]
 */

const UPCOMING_LEAD_MINUTES = 5;
const LATE_THRESHOLD_MINUTES = 10;
const START_WINDOW_MINUTES = 10;

/**
 * @param {Object} executionState
 * @param {string} taskId
 * @returns {boolean}
 */
function taskHasStarted(executionState, taskId, currentTaskId) {
  if (!taskId) return false;
  if (currentTaskId === taskId) return true;
  return executionState?.[taskId]?.status === 'active';
}

/**
 * @param {Object} params
 * @param {Object|null} params.currentBlock
 * @param {Object|null} params.nextBlock
 * @param {number} params.nowMinutes
 * @param {Record<string, { status?: string }>} [params.executionState]
 * @param {string|null} [params.currentTaskId]
 * @param {boolean} [params.interruptible]
 * @returns {AssistantPrompt|null}
 */
export function resolveAssistantPrompt({
  currentBlock,
  nextBlock,
  nowMinutes,
  executionState = {},
  currentTaskId = null,
  interruptible = true,
}) {
  if (!interruptible) return null;

  /** @type {AssistantPrompt|null} */
  let prompt = null;

  if (currentBlock?.taskId) {
    const blockKey = assistantBlockKey(currentBlock);
    const started = taskHasStarted(executionState, currentBlock.taskId, currentTaskId);
    const minutesIntoBlock = nowMinutes - currentBlock.startMinutes;

    if (
      !started
      && !isAssistantDismissed(blockKey)
      && !isAssistantSnoozed(blockKey)
      && minutesIntoBlock >= LATE_THRESHOLD_MINUTES
      && nowMinutes < currentBlock.endMinutes
    ) {
      prompt = {
        type: 'late',
        block: currentBlock,
        blockKey,
        minutesLate: minutesIntoBlock,
      };
    } else if (
      !started
      && !isAssistantDismissed(blockKey)
      && !isAssistantSnoozed(blockKey)
      && minutesIntoBlock >= 0
      && minutesIntoBlock < LATE_THRESHOLD_MINUTES
    ) {
      prompt = {
        type: 'start',
        block: currentBlock,
        blockKey,
      };
    }
  }

  if (prompt) return prompt;

  const upcomingBlock = nextBlock?.taskId ? nextBlock : null;
  if (!upcomingBlock || !upcomingRemindersEnabled()) return null;

  const blockKey = assistantBlockKey(upcomingBlock);
  const minutesUntil = upcomingBlock.startMinutes - nowMinutes;
  const started = taskHasStarted(executionState, upcomingBlock.taskId, currentTaskId);

  if (
    !started
    && minutesUntil > 0
    && minutesUntil <= UPCOMING_LEAD_MINUTES
    && !isAssistantDismissed(blockKey)
    && !isAssistantSnoozed(blockKey)
  ) {
    return {
      type: 'upcoming',
      block: upcomingBlock,
      blockKey,
      minutesUntil,
    };
  }

  return null;
}

/**
 * @param {Object} block
 * @returns {number}
 */
export function blockDurationMinutes(block) {
  if (!block) return 0;
  return Math.max(0, (block.endMinutes ?? 0) - (block.startMinutes ?? 0));
}

export { UPCOMING_LEAD_MINUTES, LATE_THRESHOLD_MINUTES, START_WINDOW_MINUTES };
