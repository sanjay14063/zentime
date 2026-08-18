import React from 'react';
import TaskDetailsModal from './TaskDetailsModal';

/**
 * Timetable task block popup — thin wrapper around TaskDetailsModal.
 */
export default function TaskBlockActionModal(props) {
  const {
    onViewDetails,
    onSkip,
    ...rest
  } = props;

  return (
    <TaskDetailsModal
      {...rest}
      onViewTask={onViewDetails}
      onSkip={onSkip}
    />
  );
}
