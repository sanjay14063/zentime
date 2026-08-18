/**
 * Timetable Context
 *
 * Manages timetable block editing. Schedule rendering comes from ExecutionContext.
 */

import React, { createContext, useContext, useEffect, useState } from 'react';
import { db } from '../firebase/config';
import { addDoc, updateDoc, deleteDoc, doc, collection, onSnapshot } from 'firebase/firestore';
import { useExecution } from './ExecutionContext';
import {
  loadSchedulingPreferences,
  saveSchedulingPreferences,
  SCHEDULING_PREFERENCES_CHANGED_EVENT,
} from '../services/schedulingPreferences';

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
  } = execution;

  const [loading, setLoading] = useState(false);
  const [selectedBlock, setSelectedBlock] = useState(null);
  const [editingBlock, setEditingBlock] = useState(null);
  const [calendarConnection, setCalendarConnection] = useState(null);
  const [schedulingPreferences, setSchedulingPreferencesState] = useState(() => loadSchedulingPreferences());

  useEffect(() => {
    const syncSchedulingPreferences = () => {
      setSchedulingPreferencesState(loadSchedulingPreferences());
    };

    window.addEventListener(SCHEDULING_PREFERENCES_CHANGED_EVENT, syncSchedulingPreferences);
    return () => window.removeEventListener(SCHEDULING_PREFERENCES_CHANGED_EVENT, syncSchedulingPreferences);
  }, []);

  useEffect(() => {
    setLoading(!currentUser);
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setCalendarConnection(null);
      return undefined;
    }

    return onSnapshot(doc(db, 'calendar_connections', currentUser.uid), (snapshot) => {
      setCalendarConnection(snapshot.exists() ? snapshot.data() : null);
    });
  }, [currentUser]);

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
      await updateDoc(doc(db, 'timetable_blocks', blockId), {
        ...updates,
        updatedAt: new Date().toISOString(),
        isRecurring: !!updates.recurrenceRule,
      });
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

  const value = {
    blocks,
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
    createBlock,
    updateBlock,
    deleteBlock,
    moveBlock,
    resizeBlock,
  };

  return (
    <TimetableContext.Provider value={value}>
      {children}
    </TimetableContext.Provider>
  );
};
