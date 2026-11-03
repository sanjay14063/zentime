/**
 * Read-only start, end, and duration for a recovery or meal block.
 */

import React from 'react';
import { ZenDialog } from './ZenDialog';
import { formatClock } from '../execution/scheduling/conflictPolicy';
import { blockDurationMinutes, formatBlockDuration, getBlockTimes } from '../services/calendarBlockLayout';

export default function RecoveryBlockDialog({ block, onClose }) {
  if (!block) return null;

  const { start, end } = getBlockTimes(block);
  const duration = blockDurationMinutes(block);
  const isMeal = block.sourceType === 'lunch';

  return (
    <ZenDialog
      open
      title={isMeal ? 'Meal' : 'Recovery'}
      onClose={onClose}
      actions={(
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      )}
    >
      <p className="zen-dialog__message">
        Start: {Number.isFinite(start) ? formatClock(start) : '—'}
      </p>
      <p className="zen-dialog__message">
        End: {Number.isFinite(end) ? formatClock(end) : '—'}
      </p>
      <p className="zen-dialog__message">
        Duration: {formatBlockDuration(duration)}
      </p>
    </ZenDialog>
  );
}
