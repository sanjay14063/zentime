/**
 * Recurring Anchor Input Component
 * 
 * For immovable commitments: school/work, sports/gym, commute, meals, sleep
 * 
 * UX: Drag-and-drop weekly grid (Mon–Sun) with one-time onboarding wizard
 */

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HiX, HiCheck } from 'react-icons/hi';
import { createRecurringAnchor } from '../services/dataModels';
import { db } from '../firebase/config';
import { collection, addDoc, updateDoc, doc } from 'firebase/firestore';

const RecurringAnchorForm = ({ anchor, onSave, onCancel, userId }) => {
  const [title, setTitle] = useState(anchor?.title || '');
  const [type, setType] = useState(anchor?.type || 'other');
  const [startTime, setStartTime] = useState(anchor?.startTime || '09:00');
  const [endTime, setEndTime] = useState(anchor?.endTime || '17:00');
  const [daysOfWeek, setDaysOfWeek] = useState(anchor?.daysOfWeek || [1, 2, 3, 4, 5]);
  const [rigidityLevel, setRigidityLevel] = useState(anchor?.rigidityLevel || 'hard');

  const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const dayValues = [1, 2, 3, 4, 5, 6, 0]; // Monday=1, Sunday=0

  const toggleDay = (dayValue) => {
    if (daysOfWeek.includes(dayValue)) {
      setDaysOfWeek(daysOfWeek.filter(d => d !== dayValue));
    } else {
      setDaysOfWeek([...daysOfWeek, dayValue].sort());
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    const anchorData = createRecurringAnchor({
      title,
      type,
      startTime,
      endTime,
      daysOfWeek,
      rigidityLevel,
    }, userId);

    try {
      if (anchor?.id) {
        await updateDoc(doc(db, 'recurring_anchors', anchor.id), anchorData);
      } else {
        await addDoc(collection(db, 'recurring_anchors'), anchorData);
      }
      onSave();
    } catch (error) {
      console.error('Error saving anchor:', error);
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
            {anchor ? 'Edit' : 'Add'} Recurring Anchor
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
              placeholder="e.g., Work, Gym, Sleep"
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
              <option value="work">Work</option>
              <option value="school">School</option>
              <option value="sports">Sports</option>
              <option value="gym">Gym</option>
              <option value="commute">Commute</option>
              <option value="meal">Meal</option>
              <option value="sleep">Sleep</option>
              <option value="other">Other</option>
            </select>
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
                Start Time
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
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
                End Time
              </label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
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

          <div style={{ marginBottom: 'var(--spacing-4)' }}>
            <label style={{
              display: 'block',
              fontSize: '14px',
              fontWeight: 500,
              color: 'var(--text-color-dark)',
              marginBottom: 'var(--spacing-2)',
            }}>
              Days of Week
            </label>
            <div style={{
              display: 'flex',
              gap: 'var(--spacing-2)',
              flexWrap: 'wrap',
            }}>
              {dayLabels.map((label, index) => {
                const dayValue = dayValues[index];
                const isSelected = daysOfWeek.includes(dayValue);
                return (
                  <button
                    key={dayValue}
                    type="button"
                    onClick={() => toggleDay(dayValue)}
                    style={{
                      padding: 'var(--spacing-2) var(--spacing-3)',
                      borderRadius: 'var(--radius-md)',
                      border: `1px solid ${isSelected ? 'var(--primary-color)' : 'var(--border-color)'}`,
                      backgroundColor: isSelected ? 'rgba(35, 131, 226, 0.1)' : 'var(--bg-color)',
                      color: isSelected ? 'var(--primary-color)' : 'var(--text-color)',
                      fontSize: '14px',
                      fontWeight: isSelected ? 600 : 400,
                      cursor: 'pointer',
                      transition: 'all var(--transition-fast)',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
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
              Rigidity Level
            </label>
            <select
              value={rigidityLevel}
              onChange={(e) => setRigidityLevel(e.target.value)}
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
              <option value="hard">Hard (Cannot move)</option>
              <option value="soft">Soft (Can shift ±30min)</option>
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

export default RecurringAnchorForm;
