import { useMemo, useRef } from 'react';
import {
  buildExecutionScheduleView,
  computeLiveSchedule,
} from '../execution/engine/weekScheduleView.js';
import { toLocalDateKey } from '../execution/utils/dates.js';
import { buildScheduleInputSignature } from './scheduleInputSignature.js';

/**
 * React hook — single entry for ExecutionTimeline consumption.
 *
 * The live schedule reruns only when its signature changes. Navigating to
 * another week recomposes the displayed week without re-planning tasks.
 * Commitments render even when there are no tasks.
 *
 * @param {Record<string, unknown>} input Legacy-compatible scheduler input
 * @returns {ReturnType<typeof buildExecutionScheduleView> | null}
 */
export function useExecutionSchedule(input) {
  const signature = useMemo(
    () => buildScheduleInputSignature(input),
    [input],
  );

  const weekStartKey = input?.weekStart ? toLocalDateKey(input.weekStart) : '';

  const inputRef = useRef(input);
  inputRef.current = input;

  const live = useMemo(
    () => (inputRef.current ? computeLiveSchedule(inputRef.current) : null),
    [signature],
  );

  return useMemo(
    () => (live ? buildExecutionScheduleView(live, inputRef.current?.weekStart) : null),
    [live, weekStartKey],
  );
}
