/**
 * One-off Event Form Component
 * 
 * Supports natural language quick add (e.g., "Exam Friday 9–12")
 * Also supports manual entry
 */

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { HiX, HiCheck, HiSparkles } from 'react-icons/hi';
import { parse, format, addDays, startOfWeek, addWeeks } from 'date-fns';
import { createOneOffEvent } from '../services/dataModels';
import { db } from '../firebase/config';
import { collection, addDoc, updateDoc, doc } from 'firebase/firestore';

const OneOffEventForm = ({ event, onSave, onCancel, userId }) => {
  const [title, setTitle] = useState(event?.title || '');
  const [description, setDescription] = useState(event?.description || '');
  const [start, setStart] = useState(event?.start ? new Date(event.start) : new Date());
  const [end, setEnd] = useState(event?.end ? new Date(event.end) : new Date());
  const [type, setType] = useState(event?.type || 'other');
  const [quickAddText, setQuickAddText] = useState('');
  const [useQuickAdd, setUseQuickAdd] = useState(!event);

  // Natural language parsing
  const parseQuickAdd = (text) => {
    if (!text.trim()) return null;

    const lowerText = text.toLowerCase();
    let parsedStart = new Date();
    let parsedEnd = new Date();
    let parsedTitle = text;

    // Day patterns
    const dayPatterns = {
      'today': 0,
      'tomorrow': 1,
      'monday': 1,
      'tuesday': 2,
      'wednesday': 3,
      'thursday': 4,
      'friday': 5,
      'saturday': 6,
      'sunday': 0,
      'mon': 1,
      'tue': 2,
      'wed': 3,
      'thu': 4,
      'fri': 5,
      'sat': 6,
      'sun': 0,
    };

    // Find day reference
    let dayOffset = 0;
    for (const [day, offset] of Object.entries(dayPatterns)) {
      if (lowerText.includes(day)) {
        if (day === 'today') {
          dayOffset = 0;
        } else if (day === 'tomorrow') {
          dayOffset = 1;
        } else {
          // Find next occurrence of this day
          const today = new Date();
          const todayDay = today.getDay();
          const targetDay = offset === 0 ? 7 : offset; // Convert Sunday=0 to Sunday=7
          const currentDay = todayDay === 0 ? 7 : todayDay;
          dayOffset = targetDay >= currentDay 
            ? targetDay - currentDay 
            : 7 - currentDay + targetDay;
        }
        parsedTitle = text.replace(new RegExp(day, 'gi'), '').trim();
        break;
      }
    }

    parsedStart = addDays(new Date(), dayOffset);
    parsedEnd = addDays(new Date(), dayOffset);

    // Time patterns (e.g., "9-12", "9am-12pm", "9:00-12:00")
    const timePattern = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i;
    const timeMatch = text.match(timePattern);

    if (timeMatch) {
      let startHour = parseInt(timeMatch[1]);
      const startMin = parseInt(timeMatch[2] || '0');
      const startPeriod = timeMatch[3]?.toLowerCase();
      let endHour = parseInt(timeMatch[4]);
      const endMin = parseInt(timeMatch[5] || '0');
      const endPeriod = timeMatch[6]?.toLowerCase();

      // Convert to 24-hour format
      if (startPeriod === 'pm' && startHour !== 12) startHour += 12;
      if (startPeriod === 'am' && startHour === 12) startHour = 0;
      if (endPeriod === 'pm' && endHour !== 12) endHour += 12;
      if (endPeriod === 'am' && endHour === 12) endHour = 0;

      parsedStart.setHours(startHour, startMin, 0, 0);
      parsedEnd.setHours(endHour, endMin, 0, 0);

      // Remove time from title
      parsedTitle = text.replace(timePattern, '').trim();
    } else {
      // Default: 9 AM - 12 PM if no time specified
      parsedStart.setHours(9, 0, 0, 0);
      parsedEnd.setHours(12, 0, 0, 0);
    }

    // Extract title (remove day and time)
    if (!parsedTitle || parsedTitle.length < 3) {
      parsedTitle = 'Event';
    }

    return {
      title: parsedTitle,
      start: parsedStart,
      end: parsedEnd,
    };
  };

  const handleQuickAdd = () => {
    const parsed = parseQuickAdd(quickAddText);
    if (parsed) {
      setTitle(parsed.title);
      setStart(parsed.start);
      setEnd(parsed.end);
      setUseQuickAdd(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    const eventData = createOneOffEvent({
      title,
      description,
      start: start.toISOString(),
      end: end.toISOString(),
      type,
    }, userId);

    try {
      if (event?.id) {
        await updateDoc(doc(db, 'one_off_events', event.id), eventData);
      } else {
        await addDoc(collection(db, 'one_off_events'), eventData);
      }
      onSave();
    } catch (error) {
      console.error('Error saving event:', error);
    }
  };

  return (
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
        zIndex: 2000,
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
          }}>
            {event ? 'Edit' : 'Add'} Event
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

        {!event && (
          <div style={{
            marginBottom: 'var(--spacing-4)',
            padding: 'var(--spacing-3)',
            backgroundColor: 'rgba(35, 131, 226, 0.1)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid rgba(35, 131, 226, 0.3)',
          }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
              marginBottom: 'var(--spacing-2)',
            }}>
              <HiSparkles style={{ color: 'var(--primary-color)' }} />
              <label style={{
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--text-color-dark)',
              }}>
                Quick Add (Natural Language)
              </label>
            </div>
            <div style={{
              display: 'flex',
              gap: 'var(--spacing-2)',
            }}>
              <input
                type="text"
                value={quickAddText}
                onChange={(e) => setQuickAddText(e.target.value)}
                placeholder='e.g., "Exam Friday 9-12" or "Meeting tomorrow 2pm-3pm"'
                style={{
                  flex: 1,
                  padding: 'var(--spacing-2) var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--input-border)',
                  backgroundColor: 'var(--input-bg)',
                  color: 'var(--text-color)',
                  fontSize: '14px',
                }}
                onKeyPress={(e) => {
                  if (e.key === 'Enter') {
                    handleQuickAdd();
                  }
                }}
              />
              <button
                type="button"
                onClick={handleQuickAdd}
                style={{
                  padding: 'var(--spacing-2) var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  border: 'none',
                  backgroundColor: 'var(--primary-color)',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Parse
              </button>
            </div>
            <p style={{
              fontSize: '12px',
              color: 'var(--text-color-light)',
              margin: 'var(--spacing-2) 0 0 0',
            }}>
              Try: "Exam Friday 9-12", "Meeting tomorrow 2pm-3pm", "Lunch Monday 12-1"
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 'var(--spacing-4)' }}>
            <label style={{
              display: 'block',
              fontSize: '14px',
              fontWeight: 500,
              color: 'var(--text-color-dark)',
              marginBottom: 'var(--spacing-2)',
            }}>
              Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Exam, Meeting, Appointment"
              required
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

          <div style={{ marginBottom: 'var(--spacing-4)' }}>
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

          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 'var(--spacing-4)',
            marginBottom: 'var(--spacing-4)',
          }}>
            <div>
              <label style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: 500,
                color: 'var(--text-color-dark)',
                marginBottom: 'var(--spacing-2)',
              }}>
                Start Date & Time
              </label>
              <input
                type="datetime-local"
                value={format(start, "yyyy-MM-dd'T'HH:mm")}
                onChange={(e) => setStart(new Date(e.target.value))}
                required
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
                End Date & Time
              </label>
              <input
                type="datetime-local"
                value={format(end, "yyyy-MM-dd'T'HH:mm")}
                onChange={(e) => setEnd(new Date(e.target.value))}
                required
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

          <div style={{ marginBottom: 'var(--spacing-6)' }}>
            <label style={{
              display: 'block',
              fontSize: '14px',
              fontWeight: 500,
              color: 'var(--text-color-dark)',
              marginBottom: 'var(--spacing-2)',
            }}>
              Type
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              style={{
                width: '100%',
                padding: 'var(--spacing-3)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--input-border)',
                backgroundColor: 'var(--input-bg)',
                color: 'var(--text-color)',
                fontSize: '14px',
              }}
            >
              <option value="exam">Exam</option>
              <option value="appointment">Appointment</option>
              <option value="travel">Travel</option>
              <option value="meeting">Meeting</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div style={{
            display: 'flex',
            gap: 'var(--spacing-3)',
            justifyContent: 'flex-end',
          }}>
            <button
              type="button"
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
              type="submit"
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
        </form>
      </motion.div>
    </motion.div>
  );
};

export default OneOffEventForm;
