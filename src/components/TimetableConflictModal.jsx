/**
 * Timetable Conflict Resolution Modal
 *
 * Resolution-first flow: resolve displaced commitments/tasks before creating
 * the new event. Flexibility affects warnings, not whether actions appear.
 */

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HiX } from 'react-icons/hi';
import {
  formatConflictTimeRange,
  getActiveConflict,
  getConflictResolutionOptions,
  isCommitmentConflict,
} from '../services/timetableConflicts';
import { formatDisplayTimeRange } from '../services/normalization';
import './ZenDialog.css';
import './TimetableConflictModal.css';

const ConflictItem = ({ item }) => (
  <div className="timetable-conflict-modal__item">
    <div className="timetable-conflict-modal__item-title">{item.title}</div>
    <div className="timetable-conflict-modal__item-time">{formatConflictTimeRange(item)}</div>
  </div>
);

const TimetableConflictModal = ({
  analysis,
  resolvedConflictIds = [],
  onCancel,
  onScheduleProtectedOverride,
  onRescheduleTasks,
  onSkipOccurrence,
  onShiftAfter,
  onReschedule,
  onKeepExisting,
  onChooseAnotherTime,
}) => {
  const [pendingSkip, setPendingSkip] = useState(null);

  if (!analysis || analysis.canCreateDirectly) return null;

  const { conflicts, resolutions = {} } = analysis;
  const resolvedSet = resolvedConflictIds instanceof Set
    ? resolvedConflictIds
    : new Set(resolvedConflictIds);
  const activeConflict = getActiveConflict(conflicts, resolvedSet);

  if (!activeConflict) return null;

  const unresolvedCount = conflicts.filter((c) => !resolvedSet.has(c.id)).length;
  const conflictIndex = conflicts.length - unresolvedCount + 1;
  const resolution = resolutions[activeConflict.id] ?? {};
  const options = getConflictResolutionOptions(activeConflict, resolution);
  const shiftAfter = resolution.shiftAfter;
  const isHardCommitment = options.rigidity === 'hard';
  const isPreferredCommitment = options.rigidity === 'preferred';
  const isGoogleCalendar = activeConflict.sourceType === 'google_calendar'
    || activeConflict.sourceType === 'calendar'
    || options.resolveInGoogleCalendar;
  const isOutlookCalendar = activeConflict.sourceType === 'microsoft_calendar'
    || activeConflict.sourceType === 'outlook'
    || options.resolveInOutlookCalendar;

  let title = 'Scheduling conflict';
  let message = 'What would you like to do?';
  let primaryActions = null;
  let secondaryActions = null;

  if (pendingSkip) {
    title = `Skip ${pendingSkip.title} today?`;
    message = `This will remove ${pendingSkip.title} from today's timetable only. Future occurrences stay the same.`;
    primaryActions = (
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => {
          onSkipOccurrence?.(pendingSkip);
          setPendingSkip(null);
        }}
      >
        Skip today
      </button>
    );
    secondaryActions = (
      <button type="button" className="btn btn-secondary" onClick={() => setPendingSkip(null)}>
        Cancel
      </button>
    );
  } else if (activeConflict.kind === 'protected') {
    title = 'Protected time';
    message = `This overlaps with your protected ${activeConflict.title.toLowerCase()} period (${formatConflictTimeRange(activeConflict)}). Staying up may reduce tomorrow's available capacity.`;
    primaryActions = (
      <button type="button" className="btn btn-primary" onClick={onScheduleProtectedOverride}>
        Schedule anyway
      </button>
    );
    secondaryActions = (
      <>
        <button type="button" className="btn btn-secondary" onClick={onChooseAnotherTime}>
          Choose another time
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </>
    );
  } else if (activeConflict.kind === 'task') {
    title = unresolvedCount > 1
      ? `Conflict ${conflictIndex} of ${conflicts.length}: ${activeConflict.title}`
      : `This conflicts with ${activeConflict.title}`;
    message = 'What would you like to do?';
    primaryActions = (
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => onRescheduleTasks?.([activeConflict])}
      >
        Reschedule {activeConflict.title}
      </button>
    );
    secondaryActions = (
      <>
        <button type="button" className="btn btn-secondary" onClick={() => onKeepExisting?.(activeConflict)}>
          Keep {activeConflict.title}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </>
    );
  } else if (isOutlookCalendar) {
    title = unresolvedCount > 1
      ? `Conflict ${conflictIndex} of ${conflicts.length}: ${activeConflict.title}`
      : `This conflicts with an Outlook calendar event`;
    message = `${activeConflict.title} (${formatConflictTimeRange(activeConflict)}) is an imported Outlook / Microsoft 365 event. ZenTime has read-only access and did not change it. Change the event in Outlook, or move your ZenTime item instead.`;
    primaryActions = (
      <button type="button" className="btn btn-primary" onClick={onChooseAnotherTime}>
        Change the ZenTime item
      </button>
    );
    secondaryActions = (
      <>
        {activeConflict.htmlLink && (
          <a
            className="btn btn-secondary"
            href={activeConflict.htmlLink}
            target="_blank"
            rel="noreferrer"
          >
            Open in Outlook
          </a>
        )}
        <button type="button" className="btn btn-secondary" onClick={() => onKeepExisting?.(activeConflict)}>
          Keep both and acknowledge
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </>
    );
  } else if (isGoogleCalendar) {
    title = unresolvedCount > 1
      ? `Conflict ${conflictIndex} of ${conflicts.length}: ${activeConflict.title}`
      : `This conflicts with a Google Calendar event`;
    message = `${activeConflict.title} (${formatConflictTimeRange(activeConflict)}) is an imported Google Calendar event. ZenTime has read-only access and did not change it. Change the event in Google Calendar, or move your ZenTime item instead.`;
    primaryActions = (
      <button type="button" className="btn btn-primary" onClick={onChooseAnotherTime}>
        Change the ZenTime item
      </button>
    );
    secondaryActions = (
      <>
        {activeConflict.htmlLink && (
          <a
            className="btn btn-secondary"
            href={activeConflict.htmlLink}
            target="_blank"
            rel="noreferrer"
          >
            Open in Google Calendar
          </a>
        )}
        <button type="button" className="btn btn-secondary" onClick={() => onKeepExisting?.(activeConflict)}>
          Keep both and acknowledge
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </>
    );
  } else if (isCommitmentConflict(activeConflict)) {
    title = unresolvedCount > 1
      ? `Conflict ${conflictIndex} of ${conflicts.length}: ${activeConflict.title}`
      : `This conflicts with ${activeConflict.title}`;

    if (isHardCommitment) {
      message = `${activeConflict.title} is marked as a fixed commitment.\n\nWhat would you like to do?`;
    } else if (isPreferredCommitment) {
      message = `${activeConflict.title} is a preferred time. Keep it if you can, or move it to resolve this conflict.`;
    } else if (shiftAfter && !shiftAfter.feasible) {
      message = `${activeConflict.title} can't fit immediately after your event.\n\nWhat would you like to do?`;
    } else {
      message = 'What would you like to do?';
    }

    primaryActions = (
      <>
        {options.moveAfter && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onShiftAfter?.(activeConflict, shiftAfter)}
          >
            Move {activeConflict.title} to {formatDisplayTimeRange(shiftAfter.startMinutes, shiftAfter.endMinutes)}
          </button>
        )}
        {options.reschedule && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onReschedule?.(activeConflict)}
          >
            Reschedule {activeConflict.title}
          </button>
        )}
        {options.skip && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              if (isHardCommitment) {
                setPendingSkip(activeConflict);
              } else {
                onSkipOccurrence?.(activeConflict);
              }
            }}
          >
            Skip {activeConflict.title} today
          </button>
        )}
      </>
    );
    secondaryActions = (
      <>
        <button type="button" className="btn btn-secondary" onClick={() => onKeepExisting?.(activeConflict)}>
          Keep {activeConflict.title}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onChooseAnotherTime}>
          Choose another time
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </>
    );
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onCancel}
        className="zen-overlay"
        style={{ zIndex: 1100 }}
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={(e) => e.stopPropagation()}
          className="zen-dialog timetable-conflict-modal"
        >
          <header className="zen-dialog__header">
            <h2 className="zen-dialog__title">{title}</h2>
            <button type="button" onClick={onCancel} className="btn-icon" aria-label="Close">
              <HiX />
            </button>
          </header>

          {!pendingSkip && <ConflictItem item={activeConflict} />}

          <p className="timetable-conflict-modal__message">
            {message.split('\n\n').map((part) => (
              <span key={part} className="timetable-conflict-modal__message-part">{part}</span>
            ))}
          </p>

          <div className="timetable-conflict-modal__actions">
            <div className="timetable-conflict-modal__actions-primary">
              {primaryActions}
            </div>
            <div className="timetable-conflict-modal__actions-secondary">
              {secondaryActions}
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default TimetableConflictModal;
