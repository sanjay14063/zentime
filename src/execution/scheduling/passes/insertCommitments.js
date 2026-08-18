import { ExecutionBlockType } from '../../models/ExecutionBlock.ts';
import { blockId } from '../utils.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */

/**
 * Pass 1 — Insert commitments as locked COMMITMENT blocks.
 *
 * @param {ExecutionContext} context
 * @returns {{ commitmentBlocks: ExecutionBlock[], state: { commitmentBlocks: ExecutionBlock[] } }}
 */
export function insertCommitments(context) {
  /** @type {ExecutionBlock[]} */
  const commitmentBlocks = context.commitments.map((commitment) => ({
    id: blockId('cmt', commitment.dateKey, commitment.startMinutes, commitment.id),
    type: ExecutionBlockType.COMMITMENT,
    dateKey: commitment.dateKey,
    startMinutes: commitment.startMinutes,
    endMinutes: commitment.endMinutes,
    title: commitment.title,
    isLocked: true,
    source: 'schedulerV1.pass1',
    commitmentId: commitment.id,
    ...(commitment.category ? { category: commitment.category } : {}),
    ...(commitment.overnightGroupId
      ? {
        overnightGroupId: commitment.overnightGroupId,
        segmentIndex: commitment.segmentIndex,
        segmentTotal: commitment.segmentTotal,
        continuesNextDay: commitment.continuesNextDay,
        continuedFromPreviousDay: commitment.continuedFromPreviousDay,
      }
      : {}),
  }));

  return {
    commitmentBlocks,
    state: { commitmentBlocks },
  };
}
