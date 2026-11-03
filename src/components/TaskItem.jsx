import React, { useEffect, useRef, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { HiPlay, HiPencil, HiTrash, HiCheckCircle } from 'react-icons/hi';
import { getUserPriorityLabel, getPriorityBand, normalizeUserPriority } from '../services/priorityEngine';
import { resolveDurationDisplay } from '../services/durationDisplay';
import { ProjectColorLabel } from './ProjectColorIndicator';

const formatCompletedAt = (iso) => {
  if (!iso) return null;
  const date = new Date(iso);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (isToday) return `Done today · ${time}`;
  return `Done ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${time}`;
};

/**
 * Presentational row. Used by sortable items and DragOverlay.
 * Overlay must mirror source layout (including actions) so title/meta do not reflow.
 */
function TaskRowView({
  task,
  overlay = false,
  style,
  setNodeRef,
  attributes,
  listeners,
  onToggleComplete,
  onEdit,
  onDelete,
  onStartFocusMode,
  onOpenDetail,
  onRestore,
  onRename,
  priorityInfo = null,
  showPriorityExplanation = false,
  isBlocked = false,
  blockedByTitle = null,
  isHighlighted = false,
  isCompleting = false,
  showCompletedMeta = false,
  isSelected = false,
  projects = new Map(),
  showProjectMeta = false,
  isSortableDragging = false,
}) {
  const [renaming, setRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const renamingRef = useRef(false);
  const titleRef = useRef(null);
  const refocusTitleRef = useRef(false);

  useEffect(() => {
    if (renaming || !refocusTitleRef.current) return;
    refocusTitleRef.current = false;
    titleRef.current?.focus({ preventScroll: true });
  }, [renaming]);

  if (!task) return null;

  const canRename = Boolean(onRename) && !overlay && !task.completed && !showCompletedMeta && !onRestore;

  const startRename = () => {
    if (!canRename) return;
    renamingRef.current = true;
    setDraftTitle(task.title || '');
    setRenaming(true);
  };

  /** Enter and blur both end editing; the ref keeps the second of them from saving again. */
  const endRename = (commit, refocus = false) => {
    if (!renamingRef.current) return;
    renamingRef.current = false;
    refocusTitleRef.current = refocus;
    setRenaming(false);
    const next = draftTitle.trim();
    if (commit && next && next !== task.title) onRename(task.id, next);
  };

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
  const userPriority = normalizeUserPriority(task.priority, 3);
  const userPriorityLabel = getUserPriorityLabel(userPriority);
  const priorityTier = userPriority >= 5 ? 'critical' : userPriority >= 4 ? 'high' : userPriority <= 2 ? 'low' : 'medium';
  const shownPriorityBand = !showCompletedMeta && showPriorityExplanation && priorityInfo && Number.isFinite(priorityInfo.priorityScore)
    ? getPriorityBand(priorityInfo.priorityScore)
    : null;
  const taskProject = task.projectId && projects instanceof Map
    ? projects.get(task.projectId)
    : null;

  const rowClass = [
    'zen-task-row',
    task.completed || showCompletedMeta ? 'zen-task-row--completed' : '',
    blocked ? 'zen-task-row--blocked' : '',
    isHighlighted ? 'zen-task-row--new' : '',
    isCompleting ? 'zen-task-row--completing' : '',
    overlay ? 'zen-task-row--drag-overlay' : '',
    isSortableDragging ? 'zen-task-row--drag-source' : '',
    isSelected ? 'zen-task-row--active' : '',
    onOpenDetail && !overlay ? 'zen-task-row--selectable' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const isRowControl = (target) => (
    target instanceof Element && Boolean(target.closest('button, a, input, textarea, select'))
  );

  const handleRowClick = (event) => {
    if (!onOpenDetail || overlay) return;
    if (isRowControl(event.target)) return;
    onOpenDetail(task);
  };

  const showOpenActions = !task.completed && !showCompletedMeta;
  const showCompletedActions = showCompletedMeta || (Boolean(onRestore) && (task.completed || showCompletedMeta));

  const openActions = showOpenActions ? (
    <div className={`zen-task-row__actions${overlay ? ' zen-task-row__actions--inert' : ''}`} aria-hidden={overlay || undefined}>
      {onRestore && !overlay && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={(e) => {
            e.stopPropagation();
            onRestore(task.id);
          }}
        >
          Restore
        </button>
      )}
      {!blocked && !onRestore && (
        <button
          type="button"
          className="zen-icon-btn zen-task-row__start"
          onClick={(e) => {
            if (overlay) return;
            e.stopPropagation();
            onStartFocusMode?.(task);
          }}
          aria-label="Start focus"
          title="Start focus"
          tabIndex={overlay ? -1 : undefined}
          disabled={overlay}
        >
          <HiPlay className="icon icon-sm" aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="zen-icon-btn"
        onClick={(e) => {
          if (overlay) return;
          e.stopPropagation();
          onEdit?.();
        }}
        aria-label="Edit task"
        title="Edit task"
        tabIndex={overlay ? -1 : undefined}
        disabled={overlay}
      >
        <HiPencil className="icon icon-sm" />
      </button>
      <button
        type="button"
        className="zen-icon-btn"
        onClick={(e) => {
          if (overlay) return;
          e.stopPropagation();
          onDelete?.(task.id);
        }}
        aria-label="Delete task"
        title="Delete task"
        tabIndex={overlay ? -1 : undefined}
        disabled={overlay}
      >
        <HiTrash className="icon icon-sm" />
      </button>
    </div>
  ) : null;

  const completedActions = showCompletedActions ? (
    <div className={`zen-task-row__actions${overlay ? ' zen-task-row__actions--inert' : ''}`} aria-hidden={overlay || undefined}>
      {onRestore && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={(e) => {
            if (overlay) return;
            e.stopPropagation();
            onRestore(task.id);
          }}
          tabIndex={overlay ? -1 : undefined}
          disabled={overlay}
        >
          Restore
        </button>
      )}
      {showCompletedMeta && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={(e) => {
            if (overlay) return;
            e.stopPropagation();
            onEdit?.();
          }}
          aria-label="Edit task"
          title="Edit task"
          tabIndex={overlay ? -1 : undefined}
          disabled={overlay}
        >
          <HiPencil className="icon icon-sm" />
        </button>
      )}
    </div>
  ) : null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={rowClass}
      data-task-id={task.id}
      onClick={handleRowClick}
      {...(attributes || {})}
      {...(listeners || {})}
    >
      <button
        type="button"
        onClick={(e) => {
          if (overlay) return;
          e.stopPropagation();
          onToggleComplete?.(task.id);
        }}
        aria-label={task.completed ? 'Restore task' : 'Mark complete'}
        className={`zen-task-row__checkbox${task.completed || showCompletedMeta ? ' zen-task-row__checkbox--done' : ''}`}
        tabIndex={overlay ? -1 : undefined}
        disabled={overlay}
      >
        {(task.completed || showCompletedMeta) && (
          <HiCheckCircle className="icon icon-sm" style={{ color: 'var(--text-on-accent)' }} />
        )}
      </button>

      <div className="zen-task-row__body">
        {renaming ? (
          <input
            type="text"
            className="zen-task-row__title-input"
            value={draftTitle}
            aria-label="Task name"
            autoFocus
            onFocus={(e) => {
              const end = e.target.value.length;
              e.target.setSelectionRange(end, end);
            }}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={() => endRename(true)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                endRename(true, true);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                endRename(false, true);
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <div
            ref={titleRef}
            className="zen-task-row__title"
            onClick={() => {
              if (overlay || onOpenDetail) return;
              if (showCompletedMeta || task.completed) return;
              if (!blocked) onStartFocusMode?.(task);
            }}
            onKeyDown={(e) => {
              if (overlay) return;
              if (e.key === 'F2' && canRename) {
                e.preventDefault();
                startRename();
                return;
              }
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              if (onOpenDetail) {
                onOpenDetail(task);
                return;
              }
              if (showCompletedMeta || task.completed) return;
              if (!blocked) onStartFocusMode?.(task);
            }}
            role={!overlay && (onOpenDetail || (!task.completed && !showCompletedMeta)) ? 'button' : undefined}
            tabIndex={!overlay && (onOpenDetail || (!task.completed && !showCompletedMeta)) ? 0 : undefined}
          >
            {canRename ? (
              <span
                className="zen-task-row__title-text"
                title="Click to rename"
                onClick={(e) => {
                  e.stopPropagation();
                  startRename();
                }}
              >
                {task.title}
              </span>
            ) : task.title}
          </div>
        )}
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
                if (overlay) return;
                e.stopPropagation();
                onEdit?.();
              }}
              tabIndex={overlay ? -1 : undefined}
              disabled={overlay}
            >
              {durationDisplay.chipLabel}
            </button>
          )}
          {!showCompletedMeta && !shownPriorityBand && (priorityTier === 'high' || priorityTier === 'critical') && (
            <span className={`zen-task-row__priority zen-task-row__priority--${priorityTier}`}>
              {userPriorityLabel}
            </span>
          )}
          {!showCompletedMeta && showProjectMeta && taskProject && (
            <ProjectColorLabel project={taskProject} className="zen-task-row__project" />
          )}
          {shownPriorityBand && (
            <span
              className={`zen-task-row__priority zen-task-row__priority--${shownPriorityBand.toLowerCase()}`}
              aria-label={`Priority ${shownPriorityBand}`}
            >
              {shownPriorityBand}
            </span>
          )}
        </div>
      </div>

      {openActions}
      {completedActions}
    </div>
  );
}

function SortableTaskItem(props) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: props.task?.id,
    disabled: props.task?.completed || props.showCompletedMeta,
    data: { type: 'task' },
  });

  // Translate-only: CSS.Transform includes scale and stretches text during shift.
  const style = {
    transform: CSS.Translate.toString(transform),
    transition: isDragging ? undefined : transition,
    // Keep layout space as the placeholder; opacity via class for consistency.
    ...(isDragging ? { opacity: 0 } : null),
  };

  return (
    <TaskRowView
      {...props}
      setNodeRef={setNodeRef}
      style={style}
      attributes={attributes}
      listeners={listeners}
      isSortableDragging={isDragging}
    />
  );
}

/**
 * Task row for list + DragOverlay.
 * Overlay path never mounts useSortable (avoids fake ids / transform fights).
 */
const TaskItem = (props) => {
  const overlay = Boolean(props.isDragOverlay || props.isDragging);
  if (overlay) {
    return <TaskRowView {...props} overlay />;
  }
  if (props.showCompletedMeta || props.task?.completed) {
    return <TaskRowView {...props} />;
  }
  return <SortableTaskItem {...props} />;
};

export default TaskItem;
