/**
 * Timetable Context
 * 
 * Manages timetable state (calendar events/blocks)
 * Clean, serializable state compatible with calendar APIs
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot, addDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { endOfWeek, startOfWeek } from 'date-fns';
import { generateRecurringOccurrences, calculateBlockLayout } from '../services/timetableModels';
import { normalizeTimetableBlock } from '../services/normalization';

const TimetableContext = createContext(null);

export const useTimetable = () => {
  const context = useContext(TimetableContext);
  if (!context) {
    throw new Error('useTimetable must be used within TimetableProvider');
  }
  return context;
};

export const TimetableProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [blocks, setBlocks] = useState([]); // All blocks from Firestore
  const [googleCalendarEvents, setGoogleCalendarEvents] = useState([]);
  const [calendarConnection, setCalendarConnection] = useState(null);
  const [weekStart, setWeekStart] = useState(startOfWeek(new Date(), { weekStartsOn: 1 }));
  const [loading, setLoading] = useState(true);
  const [selectedBlock, setSelectedBlock] = useState(null);
  const [editingBlock, setEditingBlock] = useState(null);

  // Fetch blocks from Firestore
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });

    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setBlocks([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const blocksRef = collection(db, 'timetable_blocks');
    const q = query(blocksRef, where('userId', '==', currentUser.uid));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedBlocks = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      }));
      setBlocks(fetchedBlocks);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      setGoogleCalendarEvents([]);
      setCalendarConnection(null);
      return;
    }

    const eventsRef = collection(db, 'google_calendar_events');
    const eventsQuery = query(eventsRef, where('userId', '==', currentUser.uid));
    const unsubscribeEvents = onSnapshot(eventsQuery, (snapshot) => {
      const fetchedEvents = snapshot.docs
        .map((eventDoc) => ({
          id: eventDoc.id,
          ...eventDoc.data(),
        }))
        .filter((event) => event.sourceType === 'google_calendar');
      setGoogleCalendarEvents(fetchedEvents);
    });

    const connectionRef = doc(db, 'calendar_connections', currentUser.uid);
    const unsubscribeConnection = onSnapshot(connectionRef, (snapshot) => {
      setCalendarConnection(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null);
    });

    return () => {
      unsubscribeEvents();
      unsubscribeConnection();
    };
  }, [currentUser]);

  // Get blocks for current week (with recurring occurrences generated)
  const getWeekBlocks = useCallback(() => {
    const weekBlocks = [];
    const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 });
    
    // Process all blocks (both recurring and non-recurring)
    blocks.forEach(block => {
      const occurrences = generateRecurringOccurrences(block, weekStart);
      weekBlocks.push(...occurrences.map((occurrence) => normalizeTimetableBlock({
        ...occurrence,
        name: occurrence.title,
        taskId: occurrence.linkedTaskId || null,
        startMinutes: occurrence.startMinutes ?? occurrence.startTime,
        endMinutes: occurrence.endMinutes ?? occurrence.endTime,
        type: 'scheduled',
      })));
    });

    googleCalendarEvents.forEach((event) => {
      if (!event.start || !event.end) return;

      const eventStart = new Date(event.start);
      if (eventStart < weekStart || eventStart > weekEnd) {
        return;
      }

      weekBlocks.push({
        ...normalizeTimetableBlock({
          ...event,
          name: event.title,
          taskId: null,
          startMinutes: event.startMinutes ?? event.startTime,
          endMinutes: event.endMinutes ?? event.endTime,
          priority: 3,
          difficulty: 'medium',
          type: 'unscheduled',
        }),
        isImported: true,
        sourceType: 'google_calendar',
        readOnly: true,
      });
    });

    // Group by day and calculate layout for overlapping blocks
    const blocksByDay = {};
    weekBlocks.forEach(block => {
      const day = block.day; // 0=Sunday, 1=Monday, ..., 6=Saturday
      if (!blocksByDay[day]) {
        blocksByDay[day] = [];
      }
      blocksByDay[day].push(block);
    });

    // Calculate layout for each day (handles overlapping blocks)
    Object.keys(blocksByDay).forEach(day => {
      blocksByDay[day] = calculateBlockLayout(blocksByDay[day]);
    });

    return blocksByDay;
  }, [blocks, googleCalendarEvents, weekStart]);

  // Create a new block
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

  // Update a block
  const updateBlock = async (blockId, updates) => {
    if (!currentUser) return;

    try {
      const blockRef = doc(db, 'timetable_blocks', blockId);
      await updateDoc(blockRef, {
        ...updates,
        updatedAt: new Date().toISOString(),
        isRecurring: !!updates.recurrenceRule,
      });
    } catch (error) {
      console.error('Error updating block:', error);
      throw error;
    }
  };

  // Delete a block
  const deleteBlock = async (blockId) => {
    if (!currentUser) return;

    try {
      await deleteDoc(doc(db, 'timetable_blocks', blockId));
    } catch (error) {
      console.error('Error deleting block:', error);
      throw error;
    }
  };

  // Move block (change start time and day)
  const moveBlock = async (blockId, newStartTime, newDay) => {
    const block = blocks.find(b => b.id === blockId);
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

  // Resize block (change duration)
  const resizeBlock = async (blockId, newEndTime) => {
    const block = blocks.find(b => b.id === blockId);
    if (!block) return;

    await updateBlock(blockId, {
      endMinutes: newEndTime,
    });
  };

  const value = {
    // State
    blocks,
    currentUser,
    googleCalendarEvents,
    calendarConnection,
    weekStart,
    setWeekStart,
    loading,
    selectedBlock,
    setSelectedBlock,
    editingBlock,
    setEditingBlock,
    
    // Computed
    weekBlocks: getWeekBlocks(),
    
    // Actions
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
