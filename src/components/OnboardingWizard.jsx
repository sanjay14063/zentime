/**
 * Onboarding Wizard for Recurring Anchors
 * 
 * One-time guided setup for immovable commitments
 * Drag-and-drop weekly grid (Mon–Sun)
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HiArrowRight, HiArrowLeft, HiCheck, HiX } from 'react-icons/hi';
import { db, auth } from '../firebase/config';
import { collection, addDoc, doc, setDoc } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { createRecurringAnchor } from '../services/dataModels';
import { saveSchedulingPreferences, loadSchedulingPreferences } from '../services/schedulingPreferences';
import ExecutionIntensitySelector from './ExecutionIntensitySelector';

const OnboardingWizard = ({ onComplete }) => {
  const [currentStep, setCurrentStep] = useState(0);
  const [currentUser, setCurrentUser] = useState(null);
  const [anchors, setAnchors] = useState([]);
  const [editingAnchor, setEditingAnchor] = useState(null);
  const [newAnchorTitle, setNewAnchorTitle] = useState('');
  const [newAnchorStartTime, setNewAnchorStartTime] = useState('09:00');
  const [newAnchorEndTime, setNewAnchorEndTime] = useState('10:00');
  const [newAnchorDays, setNewAnchorDays] = useState([1, 2, 3, 4, 5]);
  const [executionIntensity, setExecutionIntensity] = useState(
    () => loadSchedulingPreferences().executionIntensity ?? 'PRODUCTIVE',
  );

  const commitmentTemplates = [
    { title: 'Work', type: 'work', startTime: '09:00', endTime: '17:00', daysOfWeek: [1, 2, 3, 4, 5] },
    { title: 'School', type: 'school', startTime: '08:00', endTime: '15:00', daysOfWeek: [1, 2, 3, 4, 5] },
    { title: 'Gym', type: 'gym', startTime: '18:00', endTime: '19:00', daysOfWeek: [1, 3, 5] },
    { title: 'Sleep', type: 'sleep', startTime: '22:00', endTime: '07:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
  ];

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  const toggleDay = (dayValue) => {
    if (newAnchorDays.includes(dayValue)) {
      setNewAnchorDays(newAnchorDays.filter(d => d !== dayValue));
    } else {
      setNewAnchorDays([...newAnchorDays, dayValue].sort((a, b) => a - b));
    }
  };

  const handleAddAnchor = (anchor) => {
    setAnchors([...anchors, { ...anchor, id: Date.now() }]);
  };

  const handleAddCustomAnchor = () => {
    if (!newAnchorTitle.trim()) return;
    handleAddAnchor({
      title: newAnchorTitle.trim(),
      type: 'other',
      startTime: newAnchorStartTime,
      endTime: newAnchorEndTime,
      daysOfWeek: newAnchorDays,
      rigidityLevel: 'hard',
    });
    setNewAnchorTitle('');
    setNewAnchorStartTime('09:00');
    setNewAnchorEndTime('10:00');
    setNewAnchorDays([1, 2, 3, 4, 5]);
  };

  const handleRemoveAnchor = (id) => {
    setAnchors(anchors.filter(a => a.id !== id));
  };

  const handleSave = async () => {
    if (!currentUser) return;

    try {
      // Save all anchors to Firestore
      for (const anchor of anchors) {
        const anchorData = createRecurringAnchor({
          title: anchor.title,
          type: anchor.type,
          startTime: anchor.startTime,
          endTime: anchor.endTime,
          daysOfWeek: anchor.daysOfWeek,
          rigidityLevel: anchor.rigidityLevel || 'hard',
        }, currentUser.uid);

        await addDoc(collection(db, 'recurring_anchors'), anchorData);
      }

      // Mark onboarding as complete
      await setDoc(doc(db, 'user_preferences', currentUser.uid), {
        onboardingCompleted: true,
        onboardingCompletedAt: new Date().toISOString(),
      });

      saveSchedulingPreferences({
        ...loadSchedulingPreferences(),
        executionIntensity,
      });

      onComplete();
    } catch (error) {
      console.error('Error saving anchors:', error);
    }
  };

  const steps = [
    {
      title: 'Welcome to ZenTime',
      content: (
        <div style={{ textAlign: 'center', padding: 'var(--spacing-6)' }}>
          <h3 style={{ fontSize: '24px', fontWeight: 600, marginBottom: 'var(--spacing-4)' }}>
            Let's set up your recurring commitments
          </h3>
          <p style={{ color: 'var(--text-color-light)', lineHeight: 1.6 }}>
            We'll help you add your immovable commitments like work, school, gym, and sleep.
            This helps us generate better daily plans for you.
          </p>
        </div>
      ),
    },
    {
      title: 'Add Your Commitments',
      content: (
        <div style={{ padding: 'var(--spacing-4)' }}>
          <p style={{ marginBottom: 'var(--spacing-4)', color: 'var(--text-color-light)' }}>
            Add unlimited commitments with custom times and recurring days. You can also choose a template to speed things up.
          </p>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 'var(--spacing-3)',
            marginBottom: 'var(--spacing-6)',
          }}>
            {commitmentTemplates.map(template => {
              const isSelected = anchors.some(a => a.title === template.title && a.startTime === template.startTime);
              return (
                <button
                  key={template.title}
                  onClick={() => handleAddAnchor(template)}
                  disabled={isSelected}
                  style={{
                    padding: 'var(--spacing-4)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: isSelected ? 'var(--tertiary-bg)' : 'var(--bg-color)',
                    color: 'var(--text-color)',
                    cursor: isSelected ? 'not-allowed' : 'pointer',
                    textAlign: 'left',
                    opacity: isSelected ? 0.55 : 1,
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 'var(--spacing-2)' }}>
                    {template.title}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-color-light)' }}>
                    {template.startTime} - {template.endTime}
                  </div>
                </button>
              );
            })}
          </div>

          <div style={{
            marginBottom: 'var(--spacing-6)',
            padding: 'var(--spacing-4)',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--secondary-bg)',
            border: '1px solid var(--border-color)',
          }}>
            <h4 style={{ marginBottom: 'var(--spacing-4)', fontSize: '16px', fontWeight: 600 }}>Add a custom commitment</h4>
            <div style={{ display: 'grid', gap: 'var(--spacing-3)' }}>
              <input
                type="text"
                value={newAnchorTitle}
                onChange={(e) => setNewAnchorTitle(e.target.value)}
                placeholder="Commitment name (e.g. Doctor, Gym class, Class)"
                style={{
                  width: '100%',
                  padding: 'var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-color)',
                  color: 'var(--text-color)',
                }}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--spacing-3)' }}>
                <input
                  type="time"
                  value={newAnchorStartTime}
                  onChange={(e) => setNewAnchorStartTime(e.target.value)}
                  style={{
                    width: '100%',
                    padding: 'var(--spacing-3)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-color)',
                    color: 'var(--text-color)',
                  }}
                />
                <input
                  type="time"
                  value={newAnchorEndTime}
                  onChange={(e) => setNewAnchorEndTime(e.target.value)}
                  style={{
                    width: '100%',
                    padding: 'var(--spacing-3)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-color)',
                    color: 'var(--text-color)',
                  }}
                />
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--spacing-2)' }}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, index) => {
                  const dayValue = [1, 2, 3, 4, 5, 6, 0][index];
                  const selected = newAnchorDays.includes(dayValue);
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => toggleDay(dayValue)}
                      style={{
                        padding: 'var(--spacing-2) var(--spacing-3)',
                        borderRadius: 'var(--radius-md)',
                        border: `1px solid ${selected ? 'var(--primary-color)' : 'var(--border-color)'}`,
                        backgroundColor: selected ? 'rgba(35, 131, 226, 0.12)' : 'var(--bg-color)',
                        color: selected ? 'var(--primary-color)' : 'var(--text-color)',
                        cursor: 'pointer',
                        fontSize: '13px',
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={handleAddCustomAnchor}
                style={{
                  alignSelf: 'flex-start',
                  padding: 'var(--spacing-3) var(--spacing-4)',
                  borderRadius: 'var(--radius-md)',
                  border: 'none',
                  backgroundColor: 'var(--primary-color)',
                  color: 'white',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Add commitment
              </button>
            </div>
          </div>

          {anchors.length > 0 && (
            <div>
              <h4 style={{ marginBottom: 'var(--spacing-3)' }}>Your Commitments</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-3)' }}>
                {anchors.map(anchor => (
                  <div
                    key={anchor.id}
                    style={{
                      padding: 'var(--spacing-4)',
                      backgroundColor: 'var(--bg-color)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, marginBottom: 'var(--spacing-1)' }}>{anchor.title}</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-color-light)' }}>
                        {anchor.startTime} - {anchor.endTime} • {anchor.daysOfWeek?.map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ')}
                      </div>
                    </div>
                    <button
                      onClick={() => handleRemoveAnchor(anchor.id)}
                      style={{
                        padding: 'var(--spacing-2)',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-color)',
                        backgroundColor: 'transparent',
                        color: 'var(--text-color)',
                        cursor: 'pointer',
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Execution intensity',
      content: (
        <div style={{ padding: 'var(--spacing-2) 0' }}>
          <p style={{
            margin: '0 0 var(--spacing-4) 0',
            fontSize: 13,
            color: 'var(--text-color-light)',
            lineHeight: 1.5,
          }}>
            Controls how aggressively ZenTime plans your available time. You can change this anytime in Settings.
          </p>
          <ExecutionIntensitySelector
            value={executionIntensity}
            onChange={setExecutionIntensity}
          />
        </div>
      ),
    },
    {
      title: 'You\'re All Set!',
      content: (
        <div style={{ textAlign: 'center', padding: 'var(--spacing-6)' }}>
          <div style={{ fontSize: '64px', marginBottom: 'var(--spacing-4)' }}>✨</div>
          <h3 style={{ fontSize: '24px', fontWeight: 600, marginBottom: 'var(--spacing-4)' }}>
            Ready to start planning!
          </h3>
          <p style={{ color: 'var(--text-color-light)', lineHeight: 1.6 }}>
            You can always add or edit commitments later from the Timetable page.
          </p>
        </div>
      ),
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'var(--bg-color)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2000,
        padding: 'var(--spacing-4)',
        overflowY: 'auto',
      }}
    >
      <motion.div
        initial={{ scale: 0.95, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        style={{
          backgroundColor: 'var(--secondary-bg)',
          borderRadius: 'var(--radius-lg)',
          padding: 'var(--spacing-6)',
          maxWidth: '600px',
          width: '100%',
          maxHeight: 'min(90vh, calc(100vh - 2 * var(--spacing-4)))',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: '1px solid var(--border-color)',
          boxShadow: 'var(--shadow-lg)',
          flexShrink: 0,
          margin: 'auto',
        }}
      >
        {/* Progress Indicator */}
        <div style={{
          display: 'flex',
          gap: 'var(--spacing-2)',
          marginBottom: 'var(--spacing-6)',
          flexShrink: 0,
        }}>
          {steps.map((_, index) => (
            <div
              key={index}
              style={{
                flex: 1,
                height: '4px',
                backgroundColor: index <= currentStep 
                  ? 'var(--primary-color)' 
                  : 'var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                transition: 'all var(--transition-base)',
              }}
            />
          ))}
        </div>

        {/* Step Content — scrollable when commitments overflow */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={currentStep}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
            >
              <h2 style={{
                fontSize: '28px',
                fontWeight: 600,
                marginBottom: 'var(--spacing-4)',
                textAlign: 'center',
              }}>
                {steps[currentStep].title}
              </h2>
              {steps[currentStep].content}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Navigation */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          marginTop: 'var(--spacing-6)',
          paddingTop: 'var(--spacing-4)',
          borderTop: '1px solid var(--border-color)',
          flexShrink: 0,
        }}>
          {currentStep > 0 ? (
            <button
              onClick={() => setCurrentStep(currentStep - 1)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
                padding: 'var(--spacing-3) var(--spacing-4)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-color)',
                backgroundColor: 'transparent',
                color: 'var(--text-color)',
                cursor: 'pointer',
              }}
            >
              <HiArrowLeft />
              Back
            </button>
          ) : (
            <div />
          )}
          
          {currentStep < steps.length - 1 ? (
            <button
              onClick={() => setCurrentStep(currentStep + 1)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
                padding: 'var(--spacing-3) var(--spacing-4)',
                borderRadius: 'var(--radius-md)',
                border: 'none',
                backgroundColor: 'var(--primary-color)',
                color: 'white',
                cursor: 'pointer',
              }}
            >
              Next
              <HiArrowRight />
            </button>
          ) : (
            <button
              onClick={handleSave}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
                padding: 'var(--spacing-3) var(--spacing-4)',
                borderRadius: 'var(--radius-md)',
                border: 'none',
                backgroundColor: 'var(--primary-color)',
                color: 'white',
                cursor: 'pointer',
              }}
            >
              <HiCheck />
              Complete Setup
            </button>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default OnboardingWizard;
