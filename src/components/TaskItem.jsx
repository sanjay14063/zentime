import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { HiPlay, HiPencil, HiTrash, HiCheckCircle } from 'react-icons/hi';
import { motion } from 'framer-motion';

const TaskItem = ({
  task,
  onToggleComplete,
  onEdit,
  onDelete,
  onStartFocusMode,
  isDragging = false,
  priorityInfo = null,
  showPriorityExplanation = false,
  isBlocked = false,
  blockedByTitle = null,
  isHighlighted = false,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: task?.id, disabled: isBlocked || task?.completed });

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
  const duration = task.estimatedDuration;
  const blocked = isBlocked || task.isBlocked;
  const blockLabel = blockedByTitle || task.blockedByTitle;

  const rowClass = [
    'zen-task-row',
    task.completed ? 'zen-task-row--completed' : '',
    blocked ? 'zen-task-row--blocked' : '',
    isHighlighted ? 'zen-task-row--new' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <motion.div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      initial={false}
      style={style}
      className={rowClass}
      data-task-id={task.id}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleComplete?.(task.id);
        }}
        aria-label={task.completed ? 'Mark incomplete' : 'Mark complete'}
        style={{
          width: 18,
          height: 18,
          minWidth: 18,
          borderRadius: 4,
          border: task.completed ? '2px solid var(--success-color)' : '1.5px solid var(--border-color)',
          background: task.completed ? 'var(--success-color)' : 'transparent',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {task.completed && <HiCheckCircle style={{ color: '#fff', fontSize: 12 }} />}
      </button>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 14,
            fontWeight: task.completed ? 400 : 500,
            color: task.completed ? 'var(--text-color-light)' : 'var(--text-color-dark)',
            textDecoration: task.completed ? 'line-through' : 'none',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {task.title}
        </div>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--spacing-2)',
            marginTop: 2,
            fontSize: 11,
            color: 'var(--text-color-light)',
          }}
        >
          {blocked && blockLabel && (
            <span>Blocked until: {blockLabel}</span>
          )}
          {deadlineLabel && <span>{deadlineLabel}</span>}
          {duration != null && <span>{duration}m</span>}
          {showPriorityExplanation && priorityInfo && Number.isFinite(priorityInfo.priorityScore) && (
            <span>{Math.round(priorityInfo.priorityScore)}</span>
          )}
          {showPriorityExplanation && priorityInfo?.explanation && (
            <span style={{ fontStyle: 'italic' }}>{priorityInfo.explanation}</span>
          )}
        </div>
      </div>

      {!isDragging && !task.completed && (
        <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
          {!blocked && (
            <button
              type="button"
              className="zen-icon-btn"
              onClick={(e) => {
                e.stopPropagation();
                onStartFocusMode?.(task);
              }}
              aria-label="Start focus"
            >
              <HiPlay size={16} />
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
            <HiPencil size={16} />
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
            <HiTrash size={16} />
          </button>
        </div>
      )}
    </motion.div>
  );
};

export default TaskItem;
