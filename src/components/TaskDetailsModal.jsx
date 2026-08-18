import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { HiCheck, HiDotsVertical, HiPlay, HiX } from 'react-icons/hi';
import TaskScheduleDebugInspector from './TaskScheduleDebugInspector';
import TaskRichTextEditor from './TaskRichTextEditor';
import TaskSubtaskList from './TaskSubtaskList';
import { normalizeDescription } from '../services/subtasks';
import {
  formatEstimatedDuration,
  formatScheduledTimeLabel,
  getSchedulingReasonBullets,
  getTaskDetailsSummary,
} from '../services/taskDetailsCopy';
import { blockAllowsExecutionActions, classifyLegacyBlock, isSleepBlock } from '../execution/adapters/blockSemantics.js';
import './TaskDetailsModal.css';

/**
 * Execution-focused task details popup.
 */
export default function TaskDetailsModal({
  block,
  task,
  completed = false,
  referenceDateKey,
  onClose,
  onStartFocus,
  onStartPomodoro,
  onComplete,
  onToggleComplete,
  onViewTask,
  onReschedule,
  onSkip,
  onDuplicate,
  onDelete,
}) {
  const [whyOpen, setWhyOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  if (!block) return null;

  const title = block.name || task?.title || 'Task';
  const explanation = block.scheduleExplanation;
  const summary = getTaskDetailsSummary(explanation, block.why);
  const reasonBullets = getSchedulingReasonBullets(explanation);
  const scheduledLabel = formatScheduledTimeLabel(
    block.dateKey ?? referenceDateKey ?? new Date().toISOString().slice(0, 10),
    block.startMinutes ?? 0,
    block.endMinutes ?? 0,
    referenceDateKey,
  );
  const durationLabel = formatEstimatedDuration(task, block);
  const blockKind = classifyLegacyBlock(block);
  const allowsExecution = blockAllowsExecutionActions(block);
  const isSleep = isSleepBlock(block);
  const taskDescription = normalizeDescription(task?.description);
  const hasSubtasks = Array.isArray(task?.subtasks) && task.subtasks.length > 0;
  const hasTaskDetails = Boolean(taskDescription) || hasSubtasks;
  const projectLabel = task?.projectName || block.projectName || null;
  const statusLabel = completed
    ? 'Completed'
    : blockKind === 'commitment'
      ? 'Commitment'
      : isSleep
        ? 'Protected'
        : 'Scheduled';

  const runAndClose = (handler) => {
    if (!handler) return;
    setMenuOpen(false);
    handler();
  };

  return (
    <AnimatePresence>
      <motion.div
        className="task-details-overlay zen-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={onClose}
        role="presentation"
      >
        <motion.div
          className="task-details-modal zen-surface-card"
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 6 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          onClick={(event) => event.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-details-title"
        >
          <header className="task-details-modal__header">
            <label className="task-details-modal__title-row">
              <input
                type="checkbox"
                className="task-details-modal__checkbox"
                checked={completed}
                onChange={() => (onToggleComplete ?? onComplete)?.()}
                aria-label={`Mark ${title} complete`}
              />
              <span className="zen-complete-check" aria-hidden="true">
                <HiCheck />
              </span>
              <div className="task-details-modal__title-wrap">
                <h2 id="task-details-title" className={`task-details-modal__title${completed ? ' is-completed' : ''}`}>
                  {title}
                </h2>
                <span className={`task-details-modal__status badge ${completed ? 'badge--success' : 'badge--secondary'}`}>
                  {statusLabel}
                </span>
              </div>
            </label>

            <div className="task-details-modal__header-actions" ref={menuRef}>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setMenuOpen((open) => !open)}
                aria-label="More actions"
                aria-expanded={menuOpen}
              >
                <HiDotsVertical />
              </button>
              <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
                <HiX />
              </button>

              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    className="task-details-modal__menu"
                    initial={{ opacity: 0, scale: 0.96, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -4 }}
                    transition={{ duration: 0.14 }}
                    role="menu"
                  >
                    {onDuplicate && (
                      <button type="button" onClick={() => runAndClose(onDuplicate)}>Duplicate</button>
                    )}
                    {allowsExecution && onSkip && (
                      <button type="button" onClick={() => runAndClose(onSkip)}>Skip Today</button>
                    )}
                    {onDelete && (
                      <button type="button" className="is-danger" onClick={() => runAndClose(onDelete)}>Delete</button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </header>

          <div className="zen-meta-chips">
            <span className="zen-meta-chip zen-meta-chip--accent">{scheduledLabel}</span>
            <span className="zen-meta-chip">{durationLabel}</span>
            {projectLabel && <span className="zen-meta-chip">{projectLabel}</span>}
          </div>

          {!isSleep && blockKind !== 'commitment' && summary && (
            <p className="task-details-modal__hint">{summary}</p>
          )}

          {isSleep && (
            <p className="task-details-modal__hint">Protected sleep and recovery time — not executable work.</p>
          )}
          {blockKind === 'commitment' && !isSleep && (
            <p className="task-details-modal__hint">Fixed commitment — not a focus session.</p>
          )}

          {allowsExecution && (
            <div className="zen-action-stack">
              <button
                type="button"
                className="btn btn-primary-gradient btn-lg btn-block"
                onClick={onStartFocus}
              >
                <HiPlay />
                Start Focus
              </button>
              <div className="zen-action-row">
                <button type="button" className="btn btn-secondary" onClick={onStartPomodoro}>
                  Pomodoro
                </button>
                {onReschedule && (
                  <button type="button" className="btn btn-secondary" onClick={onReschedule}>
                    Reschedule
                  </button>
                )}
                {onViewTask && (
                  <button type="button" className="btn btn-secondary" onClick={onViewTask}>
                    View Details
                  </button>
                )}
              </div>
            </div>
          )}

          {hasTaskDetails && (
            <section className="zen-disclosure">
              <button
                type="button"
                className="zen-disclosure__toggle"
                onClick={() => setDetailsOpen((open) => !open)}
                aria-expanded={detailsOpen}
              >
                <span className={`zen-disclosure__chevron ${detailsOpen ? 'is-open' : ''}`} aria-hidden="true">▼</span>
                Task notes & subtasks
              </button>
              <AnimatePresence initial={false}>
                {detailsOpen && (
                  <motion.div
                    className="task-details-modal__details"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    {taskDescription && (
                      <div className="task-details-modal__notes">
                        <TaskRichTextEditor value={taskDescription} readOnly />
                      </div>
                    )}
                    {hasSubtasks && (
                      <div className="task-details-modal__notes">
                        <TaskSubtaskList subtasks={task.subtasks} readOnly />
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          )}

          {reasonBullets.length > 0 && (
            <section className="zen-disclosure">
              <button
                type="button"
                className="zen-disclosure__toggle"
                onClick={() => setWhyOpen((open) => !open)}
                aria-expanded={whyOpen}
              >
                <span className={`zen-disclosure__chevron ${whyOpen ? 'is-open' : ''}`} aria-hidden="true">▼</span>
                Why this was scheduled
              </button>
              <AnimatePresence initial={false}>
                {whyOpen && (
                  <motion.ul
                    className="task-details-modal__reason-list"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    {reasonBullets.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </motion.ul>
                )}
              </AnimatePresence>
            </section>
          )}

          {explanation && (
            <section className="zen-disclosure task-details-modal__disclosure--advanced">
              <button
                type="button"
                className="zen-disclosure__toggle"
                onClick={() => setAdvancedOpen((open) => !open)}
                aria-expanded={advancedOpen}
              >
                <span className={`zen-disclosure__chevron ${advancedOpen ? 'is-open' : ''}`} aria-hidden="true">▼</span>
                Advanced scheduling
              </button>
              <AnimatePresence initial={false}>
                {advancedOpen && (
                  <motion.div
                    className="task-details-modal__advanced"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    {explanation.scoreBreakdown && (
                      <div className="task-details-modal__advanced-grid">
                        <div><span>Priority score</span><strong>{explanation.scoreBreakdown.total}</strong></div>
                        <div><span>Confidence</span><strong>{Math.round((explanation.confidence ?? 0) * 100)}%</strong></div>
                        <div><span>Duration source</span><strong>{String(explanation.durationSource).replace(/_/g, ' ')}</strong></div>
                        <div><span>Duration</span><strong>{explanation.durationMinutes} min</strong></div>
                      </div>
                    )}

                    {(explanation.debug || explanation.unscheduledDebug) && (
                      <div className="task-details-modal__debug-inspector">
                        <TaskScheduleDebugInspector explanation={explanation} />
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
