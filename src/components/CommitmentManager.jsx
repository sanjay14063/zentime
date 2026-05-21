/**
 * Commitment Manager Component
 * 
 * Allows users to manage recurring anchors and one-off events
 * After initial onboarding, users can add/edit/delete commitments
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HiPlus, HiX, HiPencil, HiCalendar, HiClock } from 'react-icons/hi';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot, addDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import RecurringAnchorForm from './RecurringAnchorForm';
import OneOffEventForm from './OneOffEventForm';

const CommitmentManager = ({ onClose }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [recurringAnchors, setRecurringAnchors] = useState([]);
  const [oneOffEvents, setOneOffEvents] = useState([]);
  const [showRecurringForm, setShowRecurringForm] = useState(false);
  const [showEventForm, setShowEventForm] = useState(false);
  const [editingAnchor, setEditingAnchor] = useState(null);
  const [editingEvent, setEditingEvent] = useState(null);
  const [activeTab, setActiveTab] = useState('recurring'); // 'recurring' or 'events'

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, []);

  // Fetch recurring anchors
  useEffect(() => {
    if (currentUser) {
      const anchorsRef = collection(db, 'recurring_anchors');
      const q = query(anchorsRef, where('userId', '==', currentUser.uid));
      
      const unsubscribe = onSnapshot(q, (snapshot) => {
        setRecurringAnchors(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      });
      
      return () => unsubscribe();
    }
  }, [currentUser]);

  // Fetch one-off events
  useEffect(() => {
    if (currentUser) {
      const eventsRef = collection(db, 'one_off_events');
      const q = query(eventsRef, where('userId', '==', currentUser.uid));
      
      const unsubscribe = onSnapshot(q, (snapshot) => {
        setOneOffEvents(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      });
      
      return () => unsubscribe();
    }
  }, [currentUser]);

  const handleDeleteAnchor = async (anchorId) => {
    if (window.confirm('Are you sure you want to delete this recurring anchor?')) {
      try {
        await deleteDoc(doc(db, 'recurring_anchors', anchorId));
      } catch (error) {
        console.error('Error deleting anchor:', error);
      }
    }
  };

  const handleDeleteEvent = async (eventId) => {
    if (window.confirm('Are you sure you want to delete this event?')) {
      try {
        await deleteDoc(doc(db, 'one_off_events', eventId));
      } catch (error) {
        console.error('Error deleting event:', error);
      }
    }
  };

  const getDayLabels = (daysOfWeek) => {
    const dayMap = { 0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat' };
    return daysOfWeek.map(d => dayMap[d] || d).join(', ');
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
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
          maxWidth: '800px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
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
          paddingBottom: 'var(--spacing-4)',
          borderBottom: '1px solid var(--border-color)',
        }}>
          <h2 style={{
            fontSize: '24px',
            fontWeight: 600,
            color: 'var(--text-color-dark)',
            margin: 0,
          }}>
            Manage Commitments
          </h2>
          <button
            onClick={onClose}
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

        {/* Tabs */}
        <div style={{
          display: 'flex',
          gap: 'var(--spacing-2)',
          marginBottom: 'var(--spacing-6)',
        }}>
          <button
            onClick={() => setActiveTab('recurring')}
            style={{
              padding: 'var(--spacing-2) var(--spacing-4)',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              backgroundColor: activeTab === 'recurring' ? 'var(--primary-color)' : 'var(--bg-color)',
              color: activeTab === 'recurring' ? 'white' : 'var(--text-color)',
              fontSize: '14px',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'all var(--transition-fast)',
            }}
          >
            Recurring Anchors
          </button>
          <button
            onClick={() => setActiveTab('events')}
            style={{
              padding: 'var(--spacing-2) var(--spacing-4)',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              backgroundColor: activeTab === 'events' ? 'var(--primary-color)' : 'var(--bg-color)',
              color: activeTab === 'events' ? 'white' : 'var(--text-color)',
              fontSize: '14px',
              fontWeight: 500,
              cursor: 'pointer',
              transition: 'all var(--transition-fast)',
            }}
          >
            One-off Events
          </button>
        </div>

        {/* Recurring Anchors Tab */}
        {activeTab === 'recurring' && (
          <div>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 'var(--spacing-4)',
            }}>
              <h3 style={{
                fontSize: '18px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
                margin: 0,
              }}>
                Recurring Anchors
              </h3>
              <button
                onClick={() => {
                  setEditingAnchor(null);
                  setShowRecurringForm(true);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-2)',
                  padding: 'var(--spacing-2) var(--spacing-4)',
                  borderRadius: 'var(--radius-md)',
                  border: 'none',
                  backgroundColor: 'var(--primary-color)',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                <HiPlus style={{ fontSize: '18px' }} />
                Add Anchor
              </button>
            </div>

            {recurringAnchors.length === 0 ? (
              <div style={{
                padding: 'var(--spacing-8)',
                textAlign: 'center',
                color: 'var(--text-color-light)',
              }}>
                <p style={{ margin: 0 }}>No recurring anchors yet. Add one to get started!</p>
              </div>
            ) : (
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--spacing-3)',
              }}>
                {recurringAnchors.map(anchor => (
                  <div
                    key={anchor.id}
                    style={{
                      padding: 'var(--spacing-4)',
                      backgroundColor: 'var(--bg-color)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <h4 style={{
                        fontSize: '16px',
                        fontWeight: 600,
                        color: 'var(--text-color-dark)',
                        margin: '0 0 var(--spacing-1) 0',
                      }}>
                        {anchor.title}
                      </h4>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 'var(--spacing-4)',
                        marginTop: 'var(--spacing-2)',
                        fontSize: '14px',
                        color: 'var(--text-color-light)',
                      }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
                          <HiClock style={{ fontSize: '16px' }} />
                          {anchor.startTime} - {anchor.endTime}
                        </span>
                        <span>{getDayLabels(anchor.daysOfWeek || [])}</span>
                        <span style={{
                          padding: 'var(--spacing-1) var(--spacing-2)',
                          backgroundColor: anchor.rigidityLevel === 'hard' 
                            ? 'rgba(239, 68, 68, 0.1)' 
                            : 'rgba(251, 191, 36, 0.1)',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '12px',
                        }}>
                          {anchor.rigidityLevel === 'hard' ? 'Hard' : 'Soft'}
                        </span>
                      </div>
                    </div>
                    <div style={{
                      display: 'flex',
                      gap: 'var(--spacing-2)',
                    }}>
                      <button
                        onClick={() => {
                          setEditingAnchor(anchor);
                          setShowRecurringForm(true);
                        }}
                        style={{
                          padding: 'var(--spacing-2)',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'transparent',
                          color: 'var(--text-color)',
                          cursor: 'pointer',
                        }}
                      >
                        <HiPencil style={{ fontSize: '18px' }} />
                      </button>
                      <button
                        onClick={() => handleDeleteAnchor(anchor.id)}
                        style={{
                          padding: 'var(--spacing-2)',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'transparent',
                          color: 'var(--text-color)',
                          cursor: 'pointer',
                        }}
                      >
                        <HiX style={{ fontSize: '18px' }} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* One-off Events Tab */}
        {activeTab === 'events' && (
          <div>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 'var(--spacing-4)',
            }}>
              <h3 style={{
                fontSize: '18px',
                fontWeight: 600,
                color: 'var(--text-color-dark)',
                margin: 0,
              }}>
                One-off Events
              </h3>
              <button
                onClick={() => {
                  setEditingEvent(null);
                  setShowEventForm(true);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-2)',
                  padding: 'var(--spacing-2) var(--spacing-4)',
                  borderRadius: 'var(--radius-md)',
                  border: 'none',
                  backgroundColor: 'var(--primary-color)',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                <HiPlus style={{ fontSize: '18px' }} />
                Add Event
              </button>
            </div>

            {oneOffEvents.length === 0 ? (
              <div style={{
                padding: 'var(--spacing-8)',
                textAlign: 'center',
                color: 'var(--text-color-light)',
              }}>
                <p style={{ margin: 0 }}>No one-off events yet. Add one to get started!</p>
              </div>
            ) : (
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--spacing-3)',
              }}>
                {oneOffEvents.map(event => (
                  <div
                    key={event.id}
                    style={{
                      padding: 'var(--spacing-4)',
                      backgroundColor: 'var(--bg-color)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <h4 style={{
                        fontSize: '16px',
                        fontWeight: 600,
                        color: 'var(--text-color-dark)',
                        margin: '0 0 var(--spacing-1) 0',
                      }}>
                        {event.title}
                      </h4>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 'var(--spacing-4)',
                        marginTop: 'var(--spacing-2)',
                        fontSize: '14px',
                        color: 'var(--text-color-light)',
                      }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
                          <HiCalendar style={{ fontSize: '16px' }} />
                          {new Date(event.start).toLocaleDateString()} {new Date(event.start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} - {new Date(event.end).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                        </span>
                      </div>
                      {event.description && (
                        <p style={{
                          fontSize: '13px',
                          color: 'var(--text-color-light)',
                          margin: 'var(--spacing-2) 0 0 0',
                        }}>
                          {event.description}
                        </p>
                      )}
                    </div>
                    <div style={{
                      display: 'flex',
                      gap: 'var(--spacing-2)',
                    }}>
                      <button
                        onClick={() => {
                          setEditingEvent(event);
                          setShowEventForm(true);
                        }}
                        style={{
                          padding: 'var(--spacing-2)',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'transparent',
                          color: 'var(--text-color)',
                          cursor: 'pointer',
                        }}
                      >
                        <HiPencil style={{ fontSize: '18px' }} />
                      </button>
                      <button
                        onClick={() => handleDeleteEvent(event.id)}
                        style={{
                          padding: 'var(--spacing-2)',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'transparent',
                          color: 'var(--text-color)',
                          cursor: 'pointer',
                        }}
                      >
                        <HiX style={{ fontSize: '18px' }} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Forms */}
        <AnimatePresence>
          {showRecurringForm && (
            <RecurringAnchorForm
              anchor={editingAnchor}
              onSave={() => {
                setShowRecurringForm(false);
                setEditingAnchor(null);
              }}
              onCancel={() => {
                setShowRecurringForm(false);
                setEditingAnchor(null);
              }}
              userId={currentUser?.uid}
            />
          )}
          {showEventForm && (
            <OneOffEventForm
              event={editingEvent}
              onSave={() => {
                setShowEventForm(false);
                setEditingEvent(null);
              }}
              onCancel={() => {
                setShowEventForm(false);
                setEditingEvent(null);
              }}
              userId={currentUser?.uid}
            />
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
};

export default CommitmentManager;
