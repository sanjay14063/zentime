/**
 * Shared block-type semantics for scheduler output and UI.
 *
 * @module adapters/blockSemantics
 */

import { ExecutionBlockType } from '../models/ExecutionBlock.ts';

/**
 * @param {{ type?: string, taskId?: string|null, sourceType?: string, category?: string, name?: string, title?: string } | null|undefined} block
 * @returns {boolean}
 */
export function isExecutableTaskBlock(block) {
  if (!block) return false;
  if (block.type === ExecutionBlockType.TASK) return Boolean(block.taskId);
  if (block.type === 'scheduled' || block.type === 'TASK') return Boolean(block.taskId);
  return Boolean(block.taskId) && block.sourceType === 'task';
}

/**
 * @param {{ category?: string, name?: string, title?: string, sourceType?: string } | null|undefined} block
 * @returns {boolean}
 */
export function isSleepBlock(block) {
  if (!block) return false;
  const category = String(block.category ?? '').toLowerCase();
  if (category === 'sleep') return true;
  const title = String(block.title ?? block.name ?? '').trim().toLowerCase();
  return title === 'sleep' || title.startsWith('sleep (cont.)');
}

/**
 * @param {{ type?: string, category?: string, name?: string, title?: string, sourceType?: string } | null|undefined} block
 * @returns {boolean}
 */
export function isProtectedRecoveryBlock(block) {
  if (!block) return false;
  if (isSleepBlock(block)) return true;
  const type = String(block.type ?? '').toUpperCase();
  if (type === ExecutionBlockType.BREAK || type === ExecutionBlockType.BUFFER || type === 'recovery') {
    return true;
  }
  const category = String(block.category ?? '').toLowerCase();
  return category === 'morning_buffer' || category === 'wind_down';
}

/**
 * @param {{ type?: string, taskId?: string|null, sourceType?: string, category?: string } | null|undefined} block
 * @returns {boolean}
 */
export function isNonExecutableCommitment(block) {
  if (!block) return false;
  const type = String(block.type ?? '').toUpperCase();
  if (type === ExecutionBlockType.COMMITMENT || block.sourceType === 'commitment' || block.sourceType === 'calendar' || block.sourceType === 'google_calendar' || block.sourceType === 'microsoft_calendar' || block.sourceType === 'outlook') {
    return true;
  }
  if (block.type === 'scheduled' && !block.taskId) return true;
  return false;
}

/**
 * Blocks that must never expose focus/pomodoro/complete actions.
 *
 * @param {{ type?: string, taskId?: string|null, sourceType?: string, category?: string, name?: string, title?: string } | null|undefined} block
 * @returns {boolean}
 */
export function blockAllowsExecutionActions(block) {
  return isExecutableTaskBlock(block) && !isProtectedRecoveryBlock(block);
}

/**
 * @param {{ type?: string, taskId?: string|null, sourceType?: string, category?: string, name?: string, title?: string } | null|undefined} block
 * @returns {'task'|'sleep'|'commitment'|'recovery'|'other'}
 */
export function classifyLegacyBlock(block) {
  if (!block) return 'other';
  if (isExecutableTaskBlock(block)) return 'task';
  if (isSleepBlock(block)) return 'sleep';
  if (block.type === 'recovery' || isProtectedRecoveryBlock(block)) return 'recovery';
  if (isNonExecutableCommitment(block)) return 'commitment';
  return 'other';
}
