/**
 * Provider-agnostic calendar vs ZenTime conflict resolver.
 */

import React, { useMemo, useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { ZenDialog } from './ZenDialog';
import TimetableConflictModal from './TimetableConflictModal';
import { useScheduleConflicts } from '../contexts/ScheduleConflictContext';
import { useExecution } from '../contexts/ExecutionContext';
import {
  calendarProviderLabel,
  formatClock,
  formatClockRange,
  formatDurationPhrase,
} from '../execution/scheduling/conflictPolicy';
import { CLOCK_GRANULARITY_MINUTES, ceilToClockGrid } from '../execution/scheduling/utils';
import {
  canRescheduleCommitment,
  buildChosenPlacement,
  commitmentDurationMinutes,
} from '../services/scheduleConflicts';
import { findAlternativeSlot } from '../services/timetableConflicts';
import { toLocalDateKey } from '../services/dayPlanner';
import GlideSelect from './GlideSelect';
import './ScheduleConflictResolver.css';

const Pair = ({ conflict }) => (
  <div className="schedule-conflict-pair">
    <div className="schedule-conflict-pair__item">
      <div className="schedule-conflict-pair__kicker">
        {calendarProviderLabel(conflict.provider)} event
        <span className="schedule-conflict-pair__badge">Can’t be changed in ZenTime</span>
      </div>
      <div className="schedule-conflict-pair__title">{conflict.eventTitle}</div>
      <div className="schedule-conflict-pair__time">
        {formatClockRange(conflict.eventStartMinutes, conflict.eventEndMinutes)}
      </div>
    </div>
    <div className="schedule-conflict-pair__vs">conflicts with</div>
    <div className="schedule-conflict-pair__item">
      <div className="schedule-conflict-pair__kicker">ZenTime commitment</div>
      <div className="schedule-conflict-pair__title">{conflict.commitmentTitle}</div>
      <div className="schedule-conflict-pair__time">
        {formatClockRange(conflict.commitmentStartMinutes, conflict.commitmentEndMinutes)}
      </div>
    </div>
  </div>
);

function weekDateOptions(weekStart) {
  const start = weekStart instanceof Date ? weekStart : new Date();
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index);
    return {
      dateKey: toLocalDateKey(date),
      label: format(date, 'EEEE, MMM d'),
    };
  });
}

function startOptionsForWindow(window, duration) {
  const start = ceilToClockGrid(Number(window?.startMinutes ?? 6 * 60));
  const end = Number(window?.endMinutes ?? 23 * 60);
  const options = [];
  for (let minutes = start; minutes + duration <= end; minutes += CLOCK_GRANULARITY_MINUTES) {
    options.push(minutes);
  }
  return options;
}

const Chooser = ({ conflict, executionWindowsByDay, weekStart, error, onCancel, onConfirm }) => {
  const duration = commitmentDurationMinutes(conflict);
  const [dateKey, setDateKey] = useState(conflict.dateKey || toLocalDateKey(new Date()));
  const [startMinutes, setStartMinutes] = useState(
    ceilToClockGrid(Number(conflict.commitmentStartMinutes) || 18 * 60),
  );
  const dates = useMemo(() => weekDateOptions(weekStart), [weekStart]);
  const window = executionWindowsByDay?.[dateKey] ?? { startMinutes: 6 * 60, endMinutes: 23 * 60 };
  const starts = useMemo(() => startOptionsForWindow(window, duration), [window, duration]);
  const placement = buildChosenPlacement(conflict, dateKey, startMinutes);
  const previewDay = (() => {
    try {
      return format(parseISO(`${dateKey}T12:00:00`), 'EEEE');
    } catch {
      return dateKey;
    }
  })();

  return (
    <ZenDialog
      open
      title={`Move “${conflict.commitmentTitle}”`}
      onClose={onCancel}
      actions={(
        <>
          <button type="button" className="btn btn-primary" onClick={() => onConfirm(dateKey, startMinutes)}>
            Confirm
          </button>
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
        </>
      )}
    >
      <p className="zen-dialog__message">
        Duration: {formatDurationPhrase(duration)}. ZenTime can’t change events in your calendar.
      </p>
      <div className="schedule-conflict-chooser">
        <label className="schedule-conflict-chooser__field">
          <span>Date</span>
          <GlideSelect
            fullWidth
            ariaLabel="Date"
            value={dateKey}
            options={dates.map((item) => ({
              value: item.dateKey,
              label: item.label,
            }))}
            onChange={(next) => setDateKey(next)}
            rememberPosition
          />
        </label>
        <label className="schedule-conflict-chooser__field">
          <span>Start time</span>
          <GlideSelect
            fullWidth
            ariaLabel="Start time"
            value={starts.includes(startMinutes) ? startMinutes : ''}
            options={starts.map((minutes) => ({
              value: minutes,
              label: formatClock(minutes),
            }))}
            onChange={(next) => setStartMinutes(Number(next))}
            rememberPosition
          />
        </label>
      </div>
      <p className="schedule-conflict-chooser__preview">
        New time: {previewDay} {formatClockRange(placement.startMinutes, placement.endMinutes)}
      </p>
      {error && <p className="schedule-conflict-chooser__error">{error}</p>}
    </ZenDialog>
  );
};

const ScheduleConflictHost = () => {
  const {
    view,
    unresolved,
    attentionLabel,
    activeConflict,
    queueIndex,
    queueTotal,
    openResolver,
    closeView,
    remindLater,
    resolveNow,
    decideLater,
    keepCommitment,
    keepCalendar,
    openChooser,
    closeChooser,
    confirmChosenTime,
    chooserError,
    pendingPlacement,
    commitmentAnalysis,
    resolvedNestedIds,
    skipOverlappingCommitment,
    shiftOverlappingCommitment,
  } = useScheduleConflicts();
  const { weekStart, weekBlocks, executionSchedule } = useExecution();
  const executionWindowsByDay = executionSchedule?.result?.context?.executionWindowsByDay ?? null;

  if (view === 'recovery') {
    return (
      <ZenDialog
        open
        title="Scheduling conflicts need your attention"
        message={attentionLabel
          ? `${attentionLabel}. Resolve them now, or keep this reminder in the header until you do.`
          : 'Unresolved scheduling conflicts are waiting for a decision.'}
        onClose={remindLater}
        actions={(
          <>
            <button type="button" className="btn btn-primary" onClick={resolveNow}>
              Resolve now
            </button>
            <button type="button" className="btn btn-secondary" onClick={remindLater}>
              Remind me later
            </button>
          </>
        )}
      />
    );
  }

  if (view === 'list') {
    return (
      <ZenDialog
        open
        title="Scheduling conflicts"
        onClose={closeView}
        actions={(
          <button type="button" className="btn btn-secondary" onClick={closeView}>
            Close
          </button>
        )}
      >
        {unresolved.length === 0 ? (
          <p className="zen-dialog__message">No unresolved conflicts.</p>
        ) : (
          <ul className="schedule-conflict-list">
            {unresolved.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="schedule-conflict-list__item"
                  onClick={() => openResolver([item.id])}
                >
                  <strong>{item.commitmentTitle}</strong>
                  <span> conflicts with </span>
                  <strong>{item.eventTitle}</strong>
                </button>
              </li>
            ))}
          </ul>
        )}
      </ZenDialog>
    );
  }

  if (view === 'chooser' && activeConflict) {
    return (
      <Chooser
        conflict={activeConflict}
        executionWindowsByDay={executionWindowsByDay}
        weekStart={weekStart}
        error={chooserError}
        onCancel={closeChooser}
        onConfirm={(dateKey, startMinutes) => confirmChosenTime(activeConflict.id, dateKey, startMinutes)}
      />
    );
  }

  if (view === 'commitment-conflict' && commitmentAnalysis) {
    return (
      <TimetableConflictModal
        analysis={commitmentAnalysis}
        resolvedConflictIds={resolvedNestedIds}
        onCancel={closeChooser}
        onChooseAnotherTime={closeChooser}
        onKeepExisting={closeChooser}
        onSkipOccurrence={skipOverlappingCommitment}
        onShiftAfter={(item, shiftSlot) => shiftOverlappingCommitment(item, shiftSlot)}
        onReschedule={(item) => {
          const duration = Number(item.endMinutes) - Number(item.startMinutes);
          const date = pendingPlacement?.dateKey;
          const day = date ? new Date(`${date}T12:00:00`).getDay() : null;
          const slot = day == null ? null : findAlternativeSlot({
            day,
            duration,
            weekBlocks,
            executionWindowsByDay,
            weekStart,
            excludeIds: new Set([
              String(item.id),
              String(activeConflict?.commitmentId || ''),
            ].filter(Boolean)),
          });
          if (slot) shiftOverlappingCommitment(item, slot);
          else closeChooser();
        }}
      />
    );
  }

  if (view !== 'resolver' || !activeConflict) return null;

  const movable = canRescheduleCommitment(activeConflict);
  const progress = queueTotal > 1 ? `Conflict ${queueIndex} of ${queueTotal}` : 'Schedule conflict';
  const title = `${activeConflict.commitmentTitle} conflicts with ${calendarProviderLabel(activeConflict.provider)}`;

  return (
    <ZenDialog
      open
      title={title}
      onClose={() => decideLater(activeConflict.id)}
      actions={(
        <>
          {movable && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => keepCalendar(activeConflict.id)}
            >
              Keep calendar
            </button>
          )}
          {movable && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={openChooser}
            >
              Choose time
            </button>
          )}
          {movable && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => keepCommitment(activeConflict.id)}
            >
              Keep commitment
            </button>
          )}
          {!movable && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => keepCommitment(activeConflict.id)}
            >
              Keep both unchanged
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => decideLater(activeConflict.id)}
          >
            Decide later
          </button>
        </>
      )}
    >
      <p className="type-caption" style={{ marginTop: 0 }}>{progress}</p>
      <Pair conflict={activeConflict} />
      <p className="zen-dialog__message">
        What would you like to do? ZenTime can’t change events in your calendar.
        Keep calendar moves {activeConflict.commitmentTitle} automatically.
        Choose time lets you pick where it should go.
        Keep commitment leaves the calendar overlap visible.
      </p>
    </ZenDialog>
  );
};

export default ScheduleConflictHost;
