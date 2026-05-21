import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { HiClock, HiPlay, HiOutlineClock, HiX, HiBan } from 'react-icons/hi';
import { formatTaskDuration } from '../services/taskBehaviorEngine';

const delayOptions = [5, 10, 15];

const TaskStartModal = ({ task, onStart, onDelay, onSkip, onClose }) => {
  const [showDelayOptions, setShowDelayOptions] = useState(false);

  if (!task) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 2000,
          background: 'linear-gradient(135deg, rgba(3, 7, 18, 0.92), rgba(15, 23, 42, 0.96))',
          backdropFilter: 'blur(14px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 'var(--spacing-4)',
        }}
        onClick={onClose || undefined}
      >
        <motion.div
          initial={{ scale: 0.96, y: 18 }}
          animate={{ scale: 1, y: 0 }}
          exit={{ scale: 0.96, y: 18 }}
          onClick={(e) => e.stopPropagation()}
          style={{
            width: 'min(640px, 100%)',
            borderRadius: '28px',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            background: 'rgba(15, 23, 42, 0.92)',
            boxShadow: '0 30px 120px rgba(0, 0, 0, 0.5)',
            color: 'white',
            padding: 'var(--spacing-6)',
          }}
        >
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 'var(--spacing-5)',
          }}>
            <div>
              <div style={{
                fontSize: '12px',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                color: 'rgba(255, 255, 255, 0.58)',
                marginBottom: 'var(--spacing-1)',
              }}>
                Task Start Required
              </div>
              <h2 style={{
                margin: 0,
                fontSize: '28px',
                lineHeight: 1.1,
                fontWeight: 700,
              }}>
                {task.title}
              </h2>
            </div>

            {onClose && (
              <button
                onClick={onClose}
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  background: 'rgba(255, 255, 255, 0.04)',
                  color: 'white',
                  cursor: 'pointer',
                }}
                aria-label="Close"
              >
                <HiX style={{ fontSize: '18px' }} />
              </button>
            )}
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 'var(--spacing-3)',
            marginBottom: 'var(--spacing-5)',
          }}>
            <div style={{
              padding: 'var(--spacing-4)',
              borderRadius: '20px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}>
              <div style={{
                fontSize: '12px',
                color: 'rgba(255, 255, 255, 0.58)',
                marginBottom: 'var(--spacing-2)',
              }}>
                Duration
              </div>
              <div style={{
                fontSize: '22px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
              }}>
                <HiClock />
                {formatTaskDuration(task)}
              </div>
            </div>

            <div style={{
              padding: 'var(--spacing-4)',
              borderRadius: '20px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}>
              <div style={{
                fontSize: '12px',
                color: 'rgba(255, 255, 255, 0.58)',
                marginBottom: 'var(--spacing-2)',
              }}>
                Deadline
              </div>
              <div style={{
                fontSize: '18px',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
              }}>
                <HiOutlineClock />
                {task.deadline
                  ? new Date(task.deadline).toLocaleDateString()
                  : 'No deadline'}
              </div>
            </div>
          </div>

          {!showDelayOptions ? (
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
              gap: 'var(--spacing-3)',
            }}>
              <button
                onClick={() => onStart(task.id)}
                style={{
                  padding: 'var(--spacing-4)',
                  borderRadius: '18px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                  color: 'white',
                  fontSize: '16px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 'var(--spacing-2)',
                  minHeight: '62px',
                }}
              >
                <HiPlay style={{ fontSize: '20px' }} />
                Start
              </button>

              <button
                onClick={() => setShowDelayOptions(true)}
                style={{
                  padding: 'var(--spacing-4)',
                  borderRadius: '18px',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  background: 'rgba(255, 255, 255, 0.06)',
                  color: 'white',
                  fontSize: '16px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 'var(--spacing-2)',
                  minHeight: '62px',
                }}
              >
                Delay
              </button>

              <button
                onClick={() => onSkip(task.id)}
                style={{
                  padding: 'var(--spacing-4)',
                  borderRadius: '18px',
                  border: '1px solid rgba(239, 68, 68, 0.34)',
                  background: 'rgba(239, 68, 68, 0.12)',
                  color: '#fecaca',
                  fontSize: '16px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 'var(--spacing-2)',
                  minHeight: '62px',
                }}
              >
                <HiBan style={{ fontSize: '18px' }} />
                Skip
              </button>
            </div>
          ) : (
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
              gap: 'var(--spacing-3)',
            }}>
              {delayOptions.map((minutes) => (
                <button
                  key={minutes}
                  onClick={() => onDelay(task.id, minutes)}
                  style={{
                    padding: 'var(--spacing-4)',
                    borderRadius: '18px',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    background: 'rgba(255, 255, 255, 0.06)',
                    color: 'white',
                    fontSize: '16px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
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

