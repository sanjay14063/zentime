/**
 * Timetable Context
 *
 * Manages timetable block editing. Schedule rendering comes from ExecutionContext.
 */

import React, { createContext, useContext, useEffect, useState } from 'react';
import { db } from '../firebase/config';
import { addDoc, updateDoc, deleteDoc, doc, collection, onSnapshot, arrayUnion } from 'firebase/firestore';
import { useExecution } from './ExecutionContext';
import {
  loadSchedulingPreferences,
  saveSchedulingPreferences,
  SCHEDULING_PREFERENCES_CHANGED_EVENT,
} from '../services/schedulingPreferences';
import { AUTH_UID_CHANGED_EVENT } from '../services/authSession';
import { defaultManualEventRigidity } from '../services/timetableConflicts';
import { buildTimetableBlockUpdate } from '../services/timetableModels';

const TimetableContext = createContext(null);

export const useTimetable = () => {
  const context = useContext(TimetableContext);
  if (!context) {
    throw new Error('useTimetable must be used within TimetableProvider');
  }
  return context;
};

export const TimetableProvider = ({ children }) => {
  const execution = useExecution();
  const {
    currentUser,
    tasks,
    projects,
    weekBlocks,
    weeklyPlan,
    timeline: executionTimeline,
    scheduleExplainability,
    weekStart,
    setWeekStart,
    userBlocks: blocks,
    executionSchedule,
    recurringAnchors,
  } = execution;

  const [loading, setLoading] = useState(false);
  const [selectedBlock, setSelectedBlock] = useState(null);
  const [editingBlock, setEditingBlock] = useState(null);
  const [calendarConnection, setCalendarConnection] = useState(null);
  const [microsoftCalendarConnection, setMicrosoftCalendarConnection] = useState(null);
  const [schedulingPreferences, setSchedulingPreferencesState] = useState(() => loadSchedulingPreferences());

  useEffect(() => {
    const syncSchedulingPreferences = () => {
      setSchedulingPreferencesState(loadSchedulingPreferences());
    };

    window.addEventListener(SCHEDULING_PREFERENCES_CHANGED_EVENT, syncSchedulingPreferences);
    window.addEventListener(AUTH_UID_CHANGED_EVENT, syncSchedulingPreferences);
    return () => {
      window.removeEventListener(SCHEDULING_PREFERENCES_CHANGED_EVENT, syncSchedulingPreferences);
      window.removeEventListener(AUTH_UID_CHANGED_EVENT, syncSchedulingPreferences);
    };
  }, []);

  useEffect(() => {
    setLoading(!currentUser);
  }, [currentUser]);

  const currentUid = currentUser?.uid;

  useEffect(() => {
    setCalendarConnection(null);
    setMicrosoftCalendarConnection(null);
    if (!currentUid) {
      return undefined;
    }

    const unsubscribers = [
      onSnapshot(doc(db, 'calendar_connections', currentUid), (snapshot) => {
        setCalendarConnection(snapshot.exists() ? snapshot.data() : null);
      }),
      onSnapshot(doc(db, 'microsoft_calendar_connections', currentUid), (snapshot) => {
        setMicrosoftCalendarConnection(snapshot.exists() ? snapshot.data() : null);
      }),
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [currentUid]);

  const setSchedulingPreferences = (updates) => {
    setSchedulingPreferencesState((prev) => {
      const next = { ...prev, ...updates };
      saveSchedulingPreferences(next);
      return next;
    });
  };

  const executionWindowsByDay = executionSchedule?.result?.context?.executionWindowsByDay ?? null;

  const createBlock = async (blockData) => {
    if (!currentUser) return null;

    try {
      const newBlock = {
        ...blockData,
        startMinutes: blockData.startMinutes ?? blockData.startTime,
        endMinutes: blockData.endMinutes ?? blockData.endTime,
        rigidityLevel: blockData.rigidityLevel ?? defaultManualEventRigidity(),
        userId: currentUser.uid,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        isRecurring: !!blockData.recurrenceRule,
      };

      const docRef = await addDoc(collection(db, 'timetable_blocks'), newBlock);
      return { id: docRef.id, ...newBlock };
    } catch (error) {
      console.error('Error creating block:', error);
      throw error;
    }
  };

  const updateBlock = async (blockId, updates) => {
    if (!currentUser) return;

    try {
      await updateDoc(doc(db, 'timetable_blocks', blockId), buildTimetableBlockUpdate(updates));
    } catch (error) {
      console.error('Error updating block:', error);
      throw error;
    }
  };

  const deleteBlock = async (blockId) => {
    if (!currentUser) return;

    try {
      await deleteDoc(doc(db, 'timetable_blocks', blockId));
    } catch (error) {
      console.error('Error deleting block:', error);
      throw error;
    }
  };

  const moveBlock = async (blockId, newStartTime, newDay) => {
    const block = blocks.find((item) => item.id === blockId);
    if (!block) return;

    const currentStart = Number(block.startMinutes ?? block.startTime);
    const currentEnd = Number(block.endMinutes ?? block.endTime);
    const duration = currentEnd - currentStart;
    await updateBlock(blockId, {
      startMinutes: newStartTime,
      endMinutes: newStartTime + duration,
      day: newDay,
    });
  };

  const resizeBlock = async (blockId, newEndTime) => {
    const block = blocks.find((item) => item.id === blockId);
    if (!block) return;

    await updateBlock(blockId, {
      endMinutes: newEndTime,
    });
  };

  const skipAnchorOccurrence = async (anchorId, dateKey) => {
    if (!currentUser || !anchorId || !dateKey) return;
    await updateDoc(doc(db, 'recurring_anchors', anchorId), {
      skippedDates: arrayUnion(dateKey),
      updatedAt: new Date().toISOString(),
    });
  };

  const skipBlockOccurrence = async (blockId, dateKey) => {
    if (!currentUser || !blockId || !dateKey) return;
    await updateDoc(doc(db, 'timetable_blocks', blockId), {
      skippedOccurrences: arrayUnion(dateKey),
      updatedAt: new Date().toISOString(),
    });
  };

  const moveAnchorOccurrence = async (anchorId, dateKey, startMinutes, endMinutes) => {
    if (!currentUser || !anchorId || !dateKey) return;
    const anchor = recurringAnchors.find((item) => item.id === anchorId);
    const existingOverrides = anchor?.occurrenceOverrides ?? {};
    await updateDoc(doc(db, 'recurring_anchors', anchorId), {
      occurrenceOverrides: {
        ...existingOverrides,
        [dateKey]: { startMinutes, endMinutes },
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const moveBlockOccurrence = async (blockId, dateKey, startMinutes, endMinutes) => {
    if (!currentUser || !blockId || !dateKey) return;
    const block = blocks.find((item) => item.id === blockId);
    const existingOverrides = block?.occurrenceOverrides ?? {};
    await updateDoc(doc(db, 'timetable_blocks', blockId), {
      occurrenceOverrides: {
        ...existingOverrides,
        [dateKey]: { startMinutes, endMinutes },
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const value = {
    blocks,
    recurringAnchors,
    tasks,
    projects,
    currentUser,
    weekStart,
    setWeekStart,
    loading,
    selectedBlock,
    setSelectedBlock,
    editingBlock,
    setEditingBlock,
    weekBlocks,
    weeklyPlan,
    executionTimeline,
    scheduleExplainability,
    executionWindowsByDay,
    schedulingPreferences,
    setSchedulingPreferences,
    calendarConnection,
    microsoftCalendarConnection,
    createBlock,
    updateBlock,
    deleteBlock,
    moveBlock,
    resizeBlock,
    skipAnchorOccurrence,
    skipBlockOccurrence,
    moveAnchorOccurrence,
    moveBlockOccurrence,
  };

  return (
    <TimetableContext.Provider value={value}>
      {children}
    </TimetableContext.Provider>
  );
};
