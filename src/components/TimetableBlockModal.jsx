/**
 * Timetable Block Edit Modal
 * 
 * Fast, non-disruptive editing
 * Opens immediately after block creation
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HiX, HiCheck, HiCalendar } from 'react-icons/hi';
import { minutesToTimeString, timeStringToMinutes, getDayName } from '../services/timetableModels';

const TimetableBlockModal = ({ block, onSave, onCancel, onDelete }) => {
  const [title, setTitle] = useState(block?.name || block?.title || '');
  const [category, setCategory] = useState(block?.category || 'other');
  const [startTime, setStartTime] = useState(block ? minutesToTimeString(block.startMinutes ?? block.startTime) : '09:00');
  const [endTime, setEndTime] = useState(block ? minutesToTimeString(block.endMinutes ?? block.endTime) : '10:00');
  const [description, setDescription] = useState(block?.description || '');
  const [recurrenceType, setRecurrenceType] = useState(block?.recurrenceRule?.type || 'none');
  const [recurrenceDays, setRecurrenceDays] = useState(block?.recurrenceRule?.daysOfWeek || [1, 2, 3, 4, 5]);
  const [color, setColor] = useState(block?.color || '#2383e2');

  const categories = [
    { value: 'study', label: 'Study', color: '#6366f1' },
    { value: 'school', label: 'School', color: '#8b5cf6' },
    { value: 'work', label: 'Work', color: '#2383e2' },
    { value: 'break', label: 'Break', color: '#10b981' },
    { value: 'workout', label: 'Workout', color: '#f59e0b' },
    { value: 'other', label: 'Other', color: '#6b7280' },
  ];

  const dayOptions = [
    { value: 0, label: 'Sun' },
    { value: 1, label: 'Mon' },
    { value: 2, label: 'Tue' },
    { value: 3, label: 'Wed' },
    { value: 4, label: 'Thu' },
    { value: 5, label: 'Fri' },
    { value: 6, label: 'Sat' },
  ];

  useEffect(() => {
    if (block) {
      setTitle(block.name || block.title || '');
      setCategory(block.category || 'other');
      setStartTime(minutesToTimeString(block.startMinutes ?? block.startTime));
      setEndTime(minutesToTimeString(block.endMinutes ?? block.endTime));
      setDescription(block.description || '');
      setRecurrenceType(block.recurrenceRule?.type || 'none');
      setRecurrenceDays(block.recurrenceRule?.daysOfWeek || []);
      setColor(block.color || categories.find(c => c.value === block.category)?.color || '#2383e2');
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
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 'var(--spacing-4)',
          }}
        >
          <motion.div
            initial={{ scale: 0.95, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.95, y: 20 }}
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: 'var(--secondary-bg)',
              borderRadius: 'var(--radius-lg)',
              padding: 'var(--spacing-6)',
              maxWidth: '460px',
              width: '100%',
              border: '1px solid var(--border-color)',
              boxShadow: 'var(--shadow-lg)',
            }}
          >
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 'var(--spacing-5)',
            }}>
              <h2 style={{
                fontSize: '24px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
              }}>
                <HiCalendar style={{ color: '#34a853' }} />
                Google Calendar Event
              </h2>
              <button
                onClick={onCancel}
                style={{
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 'var(--radius-md)',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: 'var(--text-color-light)',
                  cursor: 'pointer',
                }}
              >
                <HiX style={{ fontSize: '20px' }} />
              </button>
            </div>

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
              <div style={{
                fontSize: '14px',
                color: 'var(--text-color)',
              }}>
                {minutesToTimeString(block.startMinutes ?? block.startTime)} - {minutesToTimeString(block.endMinutes ?? block.endTime)}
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

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                onClick={onCancel}
                style={{
                  padding: 'var(--spacing-2) var(--spacing-4)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-color)',
                  color: 'var(--text-color)',
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
            </div>
          </motion.div>
        </motion.div>
      </AnimatePresence>
    );
  }

  const handleSave = () => {
    if (!title.trim()) {
      alert('Please enter a title');
      return;
    }

    const startMinutes = timeStringToMinutes(startTime);
    const endMinutes = timeStringToMinutes(endTime);

    if (endMinutes <= startMinutes) {
      alert('End time must be after start time');
      return;
    }

    const blockData = {
      name: title.trim(),
      category,
      startMinutes,
      endMinutes,
      day: block?.day || 1,
      description: description.trim(),
      color: categories.find(c => c.value === category)?.color || color,
      recurrenceRule: recurrenceType !== 'none' ? {
        type: recurrenceType,
        daysOfWeek: recurrenceType === 'weekly' ? recurrenceDays : undefined,
      } : null,
    };

    onSave(blockData);
  };

  const toggleRecurrenceDay = (day) => {
    if (recurrenceDays.includes(day)) {
      setRecurrenceDays(recurrenceDays.filter(d => d !== day));
    } else {
      setRecurrenceDays([...recurrenceDays, day].sort());
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onCancel}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: 'var(--spacing-4)',
        }}
      >
        <motion.div
          initial={{ scale: 0.95, y: 20 }}
          animate={{ scale: 1, y: 0 }}
          exit={{ scale: 0.95, y: 20 }}
          onClick={(e) => e.stopPropagation()}
          style={{
            backgroundColor: 'var(--secondary-bg)',
            borderRadius: 'var(--radius-lg)',
            padding: 'var(--spacing-6)',
            maxWidth: '500px',
            width: '100%',
            border: '1px solid var(--border-color)',
            boxShadow: 'var(--shadow-lg)',
          }}
        >
          {/* Header */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 'var(--spacing-6)',
          }}>
            <h2 style={{
              fontSize: '24px',
              fontWeight: 600,
              color: 'var(--text-color-dark)',
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
            }}>
              <HiCalendar style={{ color: 'var(--primary-color)' }} />
              {block ? 'Edit Block' : 'New Block'}
            </h2>
            <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
              {block && onDelete && (
                <button
                  onClick={onDelete}
                  style={{
                    padding: 'var(--spacing-2)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'transparent',
                    color: 'var(--text-color)',
                    cursor: 'pointer',
                  }}
                >
                  Delete
                </button>
              )}
              <button
                onClick={onCancel}
                style={{
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 'var(--radius-md)',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: 'var(--text-color-light)',
                  cursor: 'pointer',
                }}
              >
                <HiX style={{ fontSize: '20px' }} />
              </button>
            </div>
          </div>

          {/* Form */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-4)' }}>
            {/* Title */}
            <div>
              <label style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--text-color-dark)',
                marginBottom: 'var(--spacing-2)',
              }}>
                Title *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Math Class, Work Meeting"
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

            {/* Category */}
            <div>
              <label style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--text-color-dark)',
                marginBottom: 'var(--spacing-2)',
              }}>
                Category
              </label>
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 'var(--spacing-2)',
              }}>
                {categories.map(cat => (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => {
                      setCategory(cat.value);
                      setColor(cat.color);
                    }}
                    style={{
                      padding: 'var(--spacing-2)',
                      borderRadius: 'var(--radius-md)',
                      border: `1px solid ${category === cat.value ? cat.color : 'var(--border-color)'}`,
                      backgroundColor: category === cat.value ? `${cat.color}20` : 'var(--bg-color)',
                      color: category === cat.value ? cat.color : 'var(--text-color)',
                      fontSize: '13px',
                      fontWeight: category === cat.value ? 600 : 400,
                      cursor: 'pointer',
                    }}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Time */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 'var(--spacing-4)',
            }}>
              <div>
                <label style={{
                  display: 'block',
                  fontSize: '14px',
                  fontWeight: 500,
                  color: 'var(--text-color-dark)',
                  marginBottom: 'var(--spacing-2)',
                }}>
                  Start Time
                </label>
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
              </div>
              <div>
                <label style={{
                  display: 'block',
                  fontSize: '14px',
                  fontWeight: 500,
                  color: 'var(--text-color-dark)',
                  marginBottom: 'var(--spacing-2)',
                }}>
                  End Time
                </label>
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

            {/* Description */}
            <div>
              <label style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--text-color-dark)',
                marginBottom: 'var(--spacing-2)',
              }}>
                Description (Optional)
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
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

            {/* Recurrence */}
            <div>
              <label style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--text-color-dark)',
                marginBottom: 'var(--spacing-2)',
              }}>
                Recurrence
              </label>
              <select
                value={recurrenceType}
                onChange={(e) => setRecurrenceType(e.target.value)}
                style={{
                  width: '100%',
                  padding: 'var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--input-border)',
                  backgroundColor: 'var(--input-bg)',
                  color: 'var(--text-color)',
                  fontSize: '14px',
                  marginBottom: recurrenceType === 'weekly' ? 'var(--spacing-3)' : 0,
                }}
              >
                <option value="none">No Recurrence</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>

              {recurrenceType === 'weekly' && (
                <div style={{
                  display: 'flex',
                  gap: 'var(--spacing-2)',
                  marginTop: 'var(--spacing-3)',
                  flexWrap: 'wrap',
                }}>
                  {dayOptions.map(day => (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => toggleRecurrenceDay(day.value)}
                      style={{
                        padding: 'var(--spacing-2) var(--spacing-3)',
                        borderRadius: 'var(--radius-md)',
                        border: `1px solid ${recurrenceDays.includes(day.value) ? 'var(--primary-color)' : 'var(--border-color)'}`,
                        backgroundColor: recurrenceDays.includes(day.value) 
                          ? 'rgba(35, 131, 226, 0.1)' 
                          : 'var(--bg-color)',
                        color: recurrenceDays.includes(day.value) 
                          ? 'var(--primary-color)' 
                          : 'var(--text-color)',
                        fontSize: '13px',
                        fontWeight: recurrenceDays.includes(day.value) ? 600 : 400,
                        cursor: 'pointer',
                      }}
                    >
                      {day.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <div style={{
            display: 'flex',
            gap: 'var(--spacing-3)',
            justifyContent: 'flex-end',
            marginTop: 'var(--spacing-6)',
            paddingTop: 'var(--spacing-4)',
            borderTop: '1px solid var(--border-color)',
          }}>
            <button
              onClick={onCancel}
              style={{
                padding: 'var(--spacing-3) var(--spacing-4)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-color)',
                backgroundColor: 'transparent',
                color: 'var(--text-color)',
                fontSize: '14px',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              style={{
                padding: 'var(--spacing-3) var(--spacing-4)',
                borderRadius: 'var(--radius-md)',
                border: 'none',
                backgroundColor: 'var(--primary-color)',
                color: 'white',
                fontSize: '14px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
              }}
            >
              <HiCheck style={{ fontSize: '18px' }} />
              Save
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default TimetableBlockModal;
