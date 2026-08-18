import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { HiCheck, HiPlay, HiX } from 'react-icons/hi';
import TaskRichTextEditor from './TaskRichTextEditor';
import TaskSubtaskList from './TaskSubtaskList';
import { resolveDurationDisplay } from '../services/durationDisplay';
import { getSubtaskProgress, serializeSubtasks } from '../services/subtasks';
import { getUserPriorityLabel } from '../services/priorityEngine';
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

/**
 * Rich task detail panel — description, subtasks, and execution actions.
 */
export default function TaskDetailPanel({
  task,
  projects = new Map(),
  onClose,
  onUpdateFields,
  onToggleComplete,
  onStartFocus,
  onDelete,
}) {
  const [description, setDescription] = useState(task?.description || '');
  const [subtasks, setSubtasks] = useState(task?.subtasks || []);
  const [saveState, setSaveState] = useState('saved');
  const saveTimerRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    setDescription(task?.description || '');
    setSubtasks(task?.subtasks || []);
    setSaveState('saved');
  }, [task?.id, task?.description, task?.subtasks]);

  useEffect(() => {
    panelRef.current?.focus();
  }, [task?.id]);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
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

  const persistFields = useCallback(async (fields) => {
    if (!task?.id || !onUpdateFields) return;
    setSaveState('saving');
    try {
      await onUpdateFields(task.id, fields);
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  }, [task?.id, onUpdateFields]);

  const scheduleSave = useCallback((fields) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setSaveState('pending');
    saveTimerRef.current = window.setTimeout(() => {
      persistFields(fields);
    }, 600);
  }, [persistFields]);

  const handleDescriptionChange = (html) => {
    setDescription(html);
    scheduleSave({ description: html || null });
  };

  const handleSubtasksChange = (next) => {
    setSubtasks(next);
    scheduleSave({ subtasks: serializeSubtasks(next) });
  };

  if (!task) return null;

  const durationDisplay = resolveDurationDisplay(task);
  const deadlineLabel = formatDeadline(task.deadline || task.hardDeadline);
  const projectName = task.projectId && projects instanceof Map
    ? projects.get(task.projectId)?.name
    : null;
  const progress = getSubtaskProgress(subtasks);
  const completed = Boolean(task.completed);
  const readOnly = completed;

  const metaParts = [
    deadlineLabel,
    durationDisplay.chipLabel,
    getUserPriorityLabel(task.priority),
    projectName,
  ].filter(Boolean);

  return (
    <AnimatePresence>
      <motion.div
        className="task-detail-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={onClose}
        role="presentation"
      >
        <motion.div
          ref={panelRef}
          className="task-detail-panel"
          initial={{ opacity: 0, scale: 0.97, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 8 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-detail-title"
          tabIndex={-1}
        >
          <header className="task-detail-panel__header">
            <label className="task-detail-panel__title-row">
              <input
                type="checkbox"
                className="task-detail-panel__checkbox"
                checked={completed}
                onChange={() => onToggleComplete?.(task.id)}
                aria-label={completed ? 'Restore task' : 'Mark complete'}
              />
              <span className="zen-complete-check" aria-hidden="true">
                <HiCheck />
              </span>
              <h1 id="task-detail-title" className={`task-detail-panel__title${completed ? ' is-completed' : ''}`}>
                {task.title}
              </h1>
            </label>
            <button type="button" className="task-detail-panel__close" onClick={onClose} aria-label="Close">
              <HiX />
            </button>
          </header>

          {metaParts.length > 0 && (
            <p className="task-detail-panel__meta">{metaParts.join(' · ')}</p>
          )}

          {progress.allComplete && !completed && (
            <p className="task-detail-panel__hint">All steps complete</p>
          )}

          {!completed && onStartFocus && (
            <button
              type="button"
              className="task-detail-panel__focus-btn"
              onClick={() => {
                onStartFocus(task);
                onClose?.();
              }}
            >
              <HiPlay aria-hidden="true" />
              Start Focus
            </button>
          )}

          <section className="task-detail-panel__section">
            <h2 className="task-detail-panel__section-label">Description</h2>
            <TaskRichTextEditor
              value={description}
              onChange={handleDescriptionChange}
              readOnly={readOnly}
              placeholder="Add notes, context, or links…"
            />
          </section>

          <section className="task-detail-panel__section">
            <h2 className="task-detail-panel__section-label">Subtasks</h2>
            <TaskSubtaskList
              subtasks={subtasks}
              onChange={handleSubtasksChange}
              readOnly={readOnly}
            />
          </section>

          <footer className="task-detail-panel__footer">
            <span className={`task-detail-panel__save${saveState === 'error' ? ' is-error' : ''}`} aria-live="polite">
              {saveState === 'saving' && 'Saving…'}
              {saveState === 'saved' && 'Saved'}
              {saveState === 'pending' && 'Unsaved changes'}
              {saveState === 'error' && 'Could not save — try again'}
            </span>
            {onDelete && (
              <button
                type="button"
                className="task-detail-panel__delete"
                onClick={() => {
                  if (window.confirm('Delete this task?')) {
                    onDelete(task.id);
                    onClose?.();
                  }
                }}
              >
                Delete
              </button>
            )}
          </footer>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
