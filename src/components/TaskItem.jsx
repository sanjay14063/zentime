import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { HiPlay, HiPencil, HiTrash, HiCheckCircle } from 'react-icons/hi';
import { motion } from 'framer-motion';
import { getPriorityLabel, getUserPriorityLabel, normalizeUserPriority } from '../services/priorityEngine';
import { resolveDurationDisplay } from '../services/durationDisplay';
import { getSubtaskProgress } from '../services/subtasks';

const formatCompletedAt = (iso) => {
  if (!iso) return null;
  const date = new Date(iso);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (isToday) return `Done today · ${time}`;
  return `Done ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${time}`;
};

const TaskItem = ({
  task,
  onToggleComplete,
  onEdit,
  onDelete,
  onStartFocusMode,
  onOpenDetail,
  isDragging = false,
  priorityInfo = null,
  showPriorityExplanation = false,
  isBlocked = false,
  blockedByTitle = null,
  isHighlighted = false,
  isCompleting = false,
  showCompletedMeta = false,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
  } = useSortable({
    id: task?.id,
    disabled: isBlocked || task?.completed || showCompletedMeta,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  if (!task) return null;

  const formatDeadline = (deadline) => {
    if (!deadline) return null;
    const date = new Date(deadline);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    if (date.toDateString() === today.toDateString()) return 'Today';
    if (date.toDateString() === tomorrow.toDateString()) return 'Tomorrow';
    if (date < today) return 'Overdue';
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  const deadlineLabel = formatDeadline(
    task.deadline || task.hardDeadline || task.softDeadline
  );
  const durationDisplay = resolveDurationDisplay(task);
  const blocked = isBlocked || task.isBlocked;
  const blockLabel = blockedByTitle || task.blockedByTitle;
  const completedAtLabel = formatCompletedAt(task.completedAt);
  const subtaskProgress = getSubtaskProgress(task.subtasks);
  const userPriority = normalizeUserPriority(task.priority, 3);
  const userPriorityLabel = getUserPriorityLabel(userPriority);
  const priorityTier = userPriority >= 5 ? 'critical' : userPriority >= 4 ? 'high' : userPriority <= 2 ? 'low' : 'medium';

  const rowClass = [
    'zen-task-row',
    task.completed || showCompletedMeta ? 'zen-task-row--completed' : '',
    blocked ? 'zen-task-row--blocked' : '',
    isHighlighted ? 'zen-task-row--new' : '',
    isCompleting ? 'zen-task-row--completing' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleComplete?.(task.id);
        }}
        aria-label={task.completed ? 'Restore task' : 'Mark complete'}
        className="zen-task-row__checkbox"
      >
        {(task.completed || showCompletedMeta) && (
          <HiCheckCircle className="icon icon-sm" style={{ color: '#fff' }} />
        )}
      </button>

      <div className="zen-task-row__body">
        <div
          className="zen-task-row__title"
          onClick={() => {
            if (showCompletedMeta || task.completed) return;
            if (onOpenDetail) {
              onOpenDetail(task);
              return;
            }
            if (!blocked) onStartFocusMode?.(task);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (showCompletedMeta || task.completed) return;
              if (onOpenDetail) onOpenDetail(task);
              else if (!blocked) onStartFocusMode?.(task);
            }
          }}
          role={!task.completed && !showCompletedMeta ? 'button' : undefined}
          tabIndex={!task.completed && !showCompletedMeta ? 0 : undefined}
        >
          {task.title}
        </div>
        <div className="zen-task-row__meta">
          {showCompletedMeta && completedAtLabel && (
            <span>{completedAtLabel}</span>
          )}
          {!showCompletedMeta && blocked && blockLabel && (
            <span>Blocked until: {blockLabel}</span>
          )}
          {!showCompletedMeta && deadlineLabel && <span>{deadlineLabel}</span>}
          {!showCompletedMeta && (
            <button
              type="button"
              className={`zen-duration-chip${durationDisplay.isEstimated ? ' zen-duration-chip--estimated' : ''}`}
              title={durationDisplay.chipTitle}
              onClick={(e) => {
                e.stopPropagation();
                onEdit?.();
              }}
            >
              {durationDisplay.chipLabel}
              {durationDisplay.isEstimated && (
                <span className="zen-duration-chip__hint">Estimated</span>
              )}
            </button>
          )}
          {!showCompletedMeta && (
            <span className={`zen-task-row__priority zen-task-row__priority--${priorityTier}`}>
              {userPriorityLabel}
            </span>
          )}
          {!showCompletedMeta && subtaskProgress.label && (
            <span className="zen-task-row__subtask-progress">{subtaskProgress.label}</span>
          )}
          {!showCompletedMeta && showPriorityExplanation && priorityInfo && Number.isFinite(priorityInfo.priorityScore) && (
            <span
              className="zen-task-row__scheduler-score"
              title="Holistic scheduler score combining deadline, priority, energy, and more"
            >
              Score {Math.round(priorityInfo.priorityScore)} · {getPriorityLabel(priorityInfo.priorityScore)}
            </span>
          )}
        </div>
      </div>

      {!isDragging && !task.completed && !showCompletedMeta && (
        <div className="zen-task-row__actions">
          {!blocked && (
            <button
              type="button"
              className="zen-start-btn"
              onClick={(e) => {
                e.stopPropagation();
                onStartFocusMode?.(task);
              }}
              aria-label="Start focus"
            >
              <HiPlay className="icon icon-sm" />
              <span>Start</span>
            </button>
          )}
          <button
            type="button"
            className="zen-icon-btn"
            onClick={(e) => {
              e.stopPropagation();
              onEdit?.();
            }}
            aria-label="Edit"
          >
            <HiPencil className="icon icon-sm" />
          </button>
          <button
            type="button"
            className="zen-icon-btn"
            onClick={(e) => {
              e.stopPropagation();
              onDelete?.(task.id);
            }}
            aria-label="Delete"
          >
            <HiTrash className="icon icon-sm" />
          </button>
        </div>
      )}

      {showCompletedMeta && (
        <div className="zen-task-row__actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={(e) => {
              e.stopPropagation();
              onEdit?.();
            }}
            aria-label="Edit"
          >
            <HiPencil className="icon icon-sm" />
          </button>
        </div>
      )}
    </>
  );

  if (showCompletedMeta || task.completed) {
    return (
      <div className={rowClass} data-task-id={task.id}>
        {content}
      </div>
    );
  }

  return (
    <motion.div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      initial={false}
      style={style}
      className={rowClass}
      data-task-id={task.id}
      layout
    >
      {content}
    </motion.div>
  );
};

export default TaskItem;
