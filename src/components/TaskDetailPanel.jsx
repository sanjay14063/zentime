import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { backdropMotion, modalMotion, prefersReducedMotion } from '../ui/motionPresets';
import { HiCheckCircle, HiPencil, HiPlay, HiX } from 'react-icons/hi';
import TaskRichTextEditor from './TaskRichTextEditor';
import TaskSubtaskList from './TaskSubtaskList';
import { resolveDurationDisplay } from '../services/durationDisplay';
import { getSubtaskProgress, serializeSubtasks } from '../services/subtasks';
import { getUserPriorityLabel } from '../services/priorityEngine';
import { useDialog } from '../contexts/DialogContext';
import { ProjectColorLabel } from './ProjectColorIndicator';
import './TaskDetailPanel.css';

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
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
};

function persistableSubtasks(list) {
  return serializeSubtasks(list).filter((item) => String(item.title || '').trim());
}

function resizeTitle(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

/**
 * Task details editor. `workspace` is the Tasks split pane; `modal` is the
 * viewport overlay used by Timetable / Today; `dock` is an in-flow side pane.
 */
export default function TaskDetailPanel({
  task,
  projects = new Map(),
  variant = 'dock',
  onClose,
  onUpdateFields,
  onToggleComplete,
  onStartFocus,
  onStartPomodoro,
  onSkip,
  onDelete,
  onEditTask,
  onRestore,
}) {
  const [title, setTitle] = useState(task?.title || '');
  const [description, setDescription] = useState(task?.description || '');
  const [subtasks, setSubtasks] = useState(task?.subtasks || []);
  const [saveState, setSaveState] = useState('saved');
  const saveTimerRef = useRef(null);
  const dirtyRef = useRef(false);
  const pendingFieldsRef = useRef({});
  const titleRef = useRef(null);
  const { confirm } = useDialog();

  useEffect(() => {
    dirtyRef.current = false;
    setTitle(task?.title || '');
    setDescription(task?.description || '');
    setSubtasks(task?.subtasks || []);
    setSaveState('saved');
    // Intentionally keyed on task id so Firestore snapshots do not reset in-progress edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- local draft must not follow array identity
  }, [task?.id]);

  // Follow renames made outside the panel (e.g. inline in the task list) unless this
  // panel has its own title edit in flight.
  useEffect(() => {
    if (!task?.id) return;
    if (titleRef.current && document.activeElement === titleRef.current) return;
    if (Object.prototype.hasOwnProperty.call(pendingFieldsRef.current, 'title')) return;
    setTitle(task.title || '');
  }, [task?.id, task?.title]);

  useEffect(() => {
    resizeTitle(titleRef.current);
  }, [title, task?.id]);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key !== 'Escape') return;
      if (e.target.closest('.task-slash-menu, input, textarea, [contenteditable="true"]')) return;
      onClose?.();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  useEffect(
    () => () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    },
    []
  );

  const persistFields = useCallback(async (fields = {}) => {
    if (!task?.id || !onUpdateFields) return;
    pendingFieldsRef.current = { ...pendingFieldsRef.current, ...fields };
    const payload = { ...pendingFieldsRef.current };
    if (Object.keys(payload).length === 0) return;
    setSaveState('saving');
    try {
      await onUpdateFields(task.id, payload);
      Object.keys(payload).forEach((key) => {
        if (pendingFieldsRef.current[key] === payload[key]) {
          delete pendingFieldsRef.current[key];
        }
      });
      if (Object.keys(pendingFieldsRef.current).length === 0) {
        dirtyRef.current = false;
        setSaveState('saved');
      } else {
        persistFields({});
      }
    } catch (error) {
      console.error('Task details save failed:', error);
      pendingFieldsRef.current = { ...payload, ...pendingFieldsRef.current };
      setSaveState('error');
    }
  }, [task?.id, onUpdateFields]);

  const scheduleSave = useCallback((fields) => {
    dirtyRef.current = true;
    pendingFieldsRef.current = { ...pendingFieldsRef.current, ...fields };
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setSaveState((current) => (current === 'error' ? 'error' : 'pending'));
    saveTimerRef.current = window.setTimeout(() => {
      persistFields({});
    }, 500);
  }, [persistFields]);

  const handleDescriptionChange = (html) => {
    setDescription(html);
    scheduleSave({ description: html || null });
  };

  const handleDescriptionBlur = (html) => {
    setDescription(html);
    pendingFieldsRef.current = { ...pendingFieldsRef.current, description: html || null };
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    persistFields({});
  };

  const handleSubtasksChange = (next) => {
    setSubtasks(next);
    scheduleSave({ subtasks: persistableSubtasks(next) });
  };

  const handleTitleChange = (event) => {
    const next = event.target.value;
    setTitle(next);
    resizeTitle(event.target);
    const trimmed = next.trim() || 'Untitled task';
    scheduleSave({ title: trimmed });
  };

  const handleTitleBlur = () => {
    const next = title.trim() || task?.title || 'Untitled task';
    setTitle(next);
    pendingFieldsRef.current = { ...pendingFieldsRef.current, title: next };
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    persistFields({});
  };

  if (!task) return null;

  const durationDisplay = resolveDurationDisplay(task);
  const deadlineLabel = formatDeadline(task.deadline || task.hardDeadline);
  const taskProject = task.projectId && projects instanceof Map
    ? projects.get(task.projectId)
    : null;
  const progress = getSubtaskProgress(subtasks);
  const completed = Boolean(task.completed);
  const readOnly = completed;
  const metaBits = [deadlineLabel, durationDisplay.chipLabel, getUserPriorityLabel(task.priority)].filter(Boolean);
  const isModal = variant === 'modal';
  const isWorkspace = variant === 'workspace';

  const reducedMotion = prefersReducedMotion();
  const panelMotion = isModal
    ? modalMotion
    : {
        initial: reducedMotion ? false : { opacity: 0, x: 8 },
        animate: { opacity: 1, x: 0 },
        exit: reducedMotion ? undefined : { opacity: 0, x: 6 },
        transition: { duration: reducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] },
      };

  const panel = (
      <motion.aside
        className={`task-detail-panel${isWorkspace ? ' task-detail-panel--workspace' : ''}${isModal ? ' task-detail-panel--modal' : ''}`}
        {...panelMotion}
        role={isModal ? 'dialog' : 'complementary'}
        aria-modal={isModal ? 'true' : undefined}
        aria-label="Task details"
        onClick={isModal ? (event) => event.stopPropagation() : undefined}
      >
        <header className="task-detail-panel__header">
          <div className="task-detail-panel__title-row">
            <button
              type="button"
              className={`zen-task-row__checkbox${completed ? ' zen-task-row__checkbox--done' : ''}`}
              onClick={() => {
                if (task.deleted) return;
                onToggleComplete?.(task.id);
              }}
              disabled={Boolean(task.deleted)}
              aria-label={completed ? 'Restore task' : 'Mark complete'}
              aria-pressed={completed}
            >
              {completed && <HiCheckCircle aria-hidden="true" />}
            </button>
            <textarea
              id="task-detail-title"
              ref={titleRef}
              rows={1}
              className={`task-detail-panel__title-input${completed ? ' is-completed' : ''}`}
              value={title}
              onChange={handleTitleChange}
              onBlur={handleTitleBlur}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.preventDefault();
              }}
              disabled={readOnly}
              aria-label="Task title"
            />
          </div>
          {onClose && (
            <button type="button" className="task-detail-panel__close" onClick={onClose} aria-label="Close task details">
              <HiX />
            </button>
          )}
        </header>

        <p className="task-detail-panel__meta">
          {metaBits.join(' · ')}
          {taskProject && (
            <>
              {metaBits.length > 0 ? ' · ' : ''}
              <ProjectColorLabel project={taskProject} />
            </>
          )}
        </p>
        {progress.allComplete && !completed && subtasks.some((item) => String(item.title || '').trim()) && (
          <p className="task-detail-panel__hint">All checklist items complete</p>
        )}

        {!completed && (onStartFocus || onStartPomodoro) && (
          <div className="task-detail-panel__actions">
            {onStartFocus && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  onStartFocus(task);
                  onClose?.();
                }}
              >
                <HiPlay aria-hidden="true" className="icon icon-sm" />
                Start Focus
              </button>
            )}
            {onStartPomodoro && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onStartPomodoro(task)}>
                Pomodoro
              </button>
            )}
          </div>
        )}

        <section className="task-detail-panel__section" aria-labelledby="task-desc-label">
          <h2 id="task-desc-label" className="task-detail-panel__section-label">Description</h2>
          <TaskRichTextEditor
            value={description}
            onChange={handleDescriptionChange}
            onBlur={handleDescriptionBlur}
            readOnly={readOnly}
            placeholder="Write notes, or type / for commands…"
          />
        </section>

        <section className="task-detail-panel__section" aria-labelledby="task-check-label">
          <h2 id="task-check-label" className="task-detail-panel__section-label">Checklist</h2>
          <TaskSubtaskList
            subtasks={subtasks}
            onChange={handleSubtasksChange}
            readOnly={readOnly}
          />
        </section>

        <footer className="task-detail-panel__footer">
          <span className={`task-detail-panel__save${saveState === 'error' ? ' is-error' : ''}`} aria-live="polite">
            {saveState === 'error' && (
              <button
                type="button"
                className="task-detail-panel__retry"
                onClick={() => persistFields({
                  title: title.trim() || task?.title || 'Untitled task',
                  description: description || null,
                  subtasks: persistableSubtasks(subtasks),
                })}
              >
                Couldn’t save — Retry
              </button>
            )}
          </span>
          <div className="task-detail-panel__footer-actions">
            {onEditTask && !readOnly && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onEditTask(task)}
              >
                <HiPencil aria-hidden="true" className="icon icon-sm" />
                Edit Task
              </button>
            )}
            {onSkip && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onSkip(task)}>
                Skip today
              </button>
            )}
            {onRestore && task.deleted && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  onRestore(task.id);
                  onClose?.();
                }}
              >
                Restore
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={async () => {
                  const confirmed = await confirm({
                    title: task.deleted ? 'Delete forever?' : 'Delete task?',
                    message: task.deleted
                      ? 'This task will be permanently removed.'
                      : 'This task will be moved to Deleted.',
                    confirmLabel: task.deleted ? 'Delete forever' : 'Move to Deleted',
                  });
                  if (!confirmed) return;
                  onDelete(task.id);
                  onClose?.();
                }}
              >
                {task.deleted ? 'Delete forever' : 'Delete'}
              </button>
            )}
          </div>
        </footer>
      </motion.aside>
  );

  if (isModal) {
    return (
      <AnimatePresence>
        <motion.div
          className="zen-overlay task-detail-panel-overlay"
          {...backdropMotion}
          onClick={onClose}
          role="presentation"
        >
          {panel}
        </motion.div>
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence>
      {panel}
    </AnimatePresence>
  );
}
