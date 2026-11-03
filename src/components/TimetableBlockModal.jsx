/**
 * Add to Timetable Modal
 *
 * Simple event creation — title, time, repeat, optional notes.
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HiX, HiCheck, HiCalendar } from 'react-icons/hi';
import {
  minutesToTimeString,
  timeStringToMinutes,
} from '../services/timetableModels';
import {
  buildRecurrenceRule,
  recurrenceRuleToSelectValue,
  defaultManualEventRigidity,
} from '../services/timetableConflicts';
import GlideSelect from './GlideSelect';

const TimetableBlockModal = ({ block, onSave, onCancel, onDelete }) => {
  const [title, setTitle] = useState(block?.name || block?.title || '');
  const [startTime, setStartTime] = useState(block ? minutesToTimeString(block.startMinutes ?? block.startTime) : '09:00');
  const [endTime, setEndTime] = useState(block ? minutesToTimeString(block.endMinutes ?? block.endTime) : '10:00');
  const [notes, setNotes] = useState(block?.description || block?.notes || '');
  const [repeat, setRepeat] = useState(recurrenceRuleToSelectValue(block?.recurrenceRule));
  const [error, setError] = useState('');

  useEffect(() => {
    if (block) {
      setTitle(block.name || block.title || '');
      setStartTime(minutesToTimeString(block.startMinutes ?? block.startTime));
      setEndTime(minutesToTimeString(block.endMinutes ?? block.endTime));
      setNotes(block.description || block.notes || '');
      setRepeat(recurrenceRuleToSelectValue(block.recurrenceRule));
    }
  }, [block]);

  if (block?.readOnly) {
    return (
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onCancel}
          className="zen-overlay"
          style={{ zIndex: 1000 }}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="zen-dialog"
            style={{ width: 'min(100%, 460px)', maxWidth: '460px' }}
          >
            <header className="zen-dialog__header">
              <h2 className="zen-dialog__title" style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
                <HiCalendar style={{ color: '#34a853' }} />
                Google Calendar Event
              </h2>
              <button type="button" onClick={onCancel} className="btn-icon" aria-label="Close">
                <HiX />
              </button>
            </header>

            <div style={{
              padding: 'var(--spacing-4)',
              borderRadius: 'var(--radius-lg)',
              backgroundColor: 'rgba(52, 168, 83, 0.08)',
              border: '1px solid rgba(52, 168, 83, 0.2)',
              marginBottom: 'var(--spacing-4)',
            }}>
              <div style={{
                fontSize: '18px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
                marginBottom: 'var(--spacing-2)',
              }}>
                {block.name || block.title}
              </div>
              <div style={{ fontSize: '14px', color: 'var(--text-color)' }}>
                {minutesToTimeString(block.startMinutes ?? block.startTime)} – {minutesToTimeString(block.endMinutes ?? block.endTime)}
              </div>
            </div>

            {block.location && (
              <p style={{ margin: '0 0 var(--spacing-3) 0', color: 'var(--text-color)' }}>
                <strong>Location:</strong> {block.location}
              </p>
            )}
            {block.description && (
              <p style={{ margin: '0 0 var(--spacing-4) 0', color: 'var(--text-color)' }}>
                <strong>Notes:</strong> {block.description}
              </p>
            )}

            <div style={{
              padding: 'var(--spacing-3)',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--bg-color)',
              border: '1px solid var(--border-color)',
              fontSize: '14px',
              color: 'var(--text-color-light)',
              marginBottom: 'var(--spacing-4)',
            }}>
              This event is read-only in ZenTime. Edit it in Google Calendar, then run sync again to refresh it here.
            </div>

            <div className="zen-dialog__actions">
              <button type="button" className="btn btn-secondary" onClick={onCancel}>
                Close
              </button>
            </div>
          </motion.div>
        </motion.div>
      </AnimatePresence>
    );
  }

  const isEditing = Boolean(block?.id && !block?.isOccurrence);

  const handleSave = () => {
    if (!title.trim()) {
      setError('Please enter a title');
      return;
    }

    const startMinutes = timeStringToMinutes(startTime);
    const endMinutes = timeStringToMinutes(endTime);

    if (endMinutes <= startMinutes) {
      setError('End time must be after start time');
      return;
    }

    setError('');

    const blockData = {
      name: title.trim(),
      startMinutes,
      endMinutes,
      day: block?.day ?? 1,
      description: notes.trim(),
      notes: notes.trim(),
      recurrenceRule: buildRecurrenceRule(repeat, block?.day ?? 1),
      rigidityLevel: block?.rigidityLevel ?? defaultManualEventRigidity(),
      category: block?.category ?? 'other',
      color: block?.color ?? '#7c3aed',
    };

    onSave(blockData);
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onCancel}
        className="zen-overlay"
        style={{ zIndex: 1000 }}
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={(e) => e.stopPropagation()}
          className="zen-dialog"
          style={{ width: 'min(100%, 480px)', maxWidth: '480px' }}
        >
          <header className="zen-dialog__header">
            <h2 className="zen-dialog__title" style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
              <HiCalendar style={{ color: 'var(--primary-color)' }} />
              {isEditing ? 'Edit event' : 'Add to timetable'}
            </h2>
            <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
              {isEditing && onDelete && (
                <button onClick={onDelete} type="button" className="btn btn-danger btn-sm">
                  Delete
                </button>
              )}
              <button type="button" onClick={onCancel} className="btn-icon" aria-label="Close">
                <HiX />
              </button>
            </div>
          </header>

          {error && <p className="zen-dialog__error">{error}</p>}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-4)' }}>
            <div>
              <label style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--text-color-dark)',
                marginBottom: 'var(--spacing-2)',
              }}>
                What is it?
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Birthday dinner, Doctor appointment"
                autoFocus
                style={{
                  width: '100%',
                  padding: 'var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--input-border)',
                  backgroundColor: 'var(--input-bg)',
                  color: 'var(--text-color)',
                  fontSize: '14px',
                }}
              />
            </div>

            <div>
              <label style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--text-color-dark)',
                marginBottom: 'var(--spacing-2)',
              }}>
                Time
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 'var(--spacing-2)', alignItems: 'center' }}>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  style={{
                    width: '100%',
                    padding: 'var(--spacing-3)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--input-border)',
                    backgroundColor: 'var(--input-bg)',
                    color: 'var(--text-color)',
                    fontSize: '14px',
                  }}
                />
                <span style={{ color: 'var(--text-color-light)' }}>–</span>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  style={{
                    width: '100%',
                    padding: 'var(--spacing-3)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--input-border)',
                    backgroundColor: 'var(--input-bg)',
                    color: 'var(--text-color)',
                    fontSize: '14px',
                  }}
                />
              </div>
            </div>

            <div>
              <label style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--text-color-dark)',
                marginBottom: 'var(--spacing-2)',
              }}>
                Repeat
              </label>
              <GlideSelect
                fullWidth
                ariaLabel="Repeat"
                value={repeat}
                options={[
                  { value: 'none', label: "Doesn't repeat" },
                  { value: 'daily', label: 'Daily' },
                  { value: 'weekly', label: 'Weekly' },
                  { value: 'weekdays', label: 'Weekdays' },
                ]}
                onChange={(next) => setRepeat(next)}
                rememberPosition
              />
            </div>

            <div>
              <label style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--text-color-dark)',
                marginBottom: 'var(--spacing-2)',
              }}>
                Notes (optional)
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add any additional details..."
                rows={3}
                style={{
                  width: '100%',
                  padding: 'var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--input-border)',
                  backgroundColor: 'var(--input-bg)',
                  color: 'var(--text-color)',
                  fontSize: '14px',
                  fontFamily: 'inherit',
                  resize: 'vertical',
                }}
              />
            </div>
          </div>

          <div className="zen-dialog__actions" style={{ marginTop: 'var(--spacing-6)' }}>
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSave}>
              <HiCheck style={{ fontSize: '18px' }} />
              {isEditing ? 'Save' : 'Add'}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default TimetableBlockModal;
