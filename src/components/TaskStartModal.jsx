import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { HiClock, HiPlay, HiOutlineClock, HiX, HiBan } from 'react-icons/hi';
import { backdropMotion, modalMotion } from '../ui/motionPresets';
import { formatTaskDuration } from '../services/taskBehaviorEngine';
import './TaskStartModal.css';

const delayOptions = [5, 10, 15];

const TaskStartModal = ({ task, onStart, onDelay, onSkip, onClose }) => {
  const [showDelayOptions, setShowDelayOptions] = useState(false);

  if (!task) return null;

  return (
    <AnimatePresence>
      <motion.div
        {...backdropMotion}
        className="zen-overlay"
        onClick={onClose || undefined}
      >
        <motion.div
          {...modalMotion}
          onClick={(e) => e.stopPropagation()}
          className="zen-dialog"
          style={{ width: 'min(100%, 640px)', maxWidth: '640px' }}
        >
          <header className="zen-dialog__header">
            <div>
              <div className="task-start-modal__eyebrow">Task Start Required</div>
              <h2 className="zen-dialog__title">{task.title}</h2>
            </div>

            {onClose && (
              <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
                <HiX />
              </button>
            )}
          </header>

          <div className="task-start-modal__stats">
            <div className="task-start-modal__stat">
              <div className="task-start-modal__stat-label">Duration</div>
              <div className="task-start-modal__stat-value">
                <HiClock />
                {formatTaskDuration(task)}
              </div>
            </div>

            <div className="task-start-modal__stat">
              <div className="task-start-modal__stat-label">Deadline</div>
              <div className="task-start-modal__stat-value">
                <HiOutlineClock />
                {task.deadline
                  ? new Date(task.deadline).toLocaleDateString()
                  : 'No deadline'}
              </div>
            </div>
          </div>

          {!showDelayOptions ? (
            <div className="task-start-modal__actions">
              <button type="button" className="btn btn-primary-gradient btn-lg" onClick={() => onStart(task.id)}>
                <HiPlay />
                Start
              </button>

              <button type="button" className="btn btn-secondary btn-lg" onClick={() => setShowDelayOptions(true)}>
                Delay
              </button>

              <button type="button" className="btn btn-danger btn-lg" onClick={() => onSkip(task.id)}>
                <HiBan />
                Skip
              </button>
            </div>
          ) : (
            <div className="task-start-modal__delay-grid">
              {delayOptions.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  className="btn btn-secondary btn-lg"
                  onClick={() => onDelay(task.id, minutes)}
                >
                  {minutes} min
                </button>
              ))}
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default TaskStartModal;
