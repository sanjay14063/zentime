/**
 * Timetable Context
 * 
 * Manages timetable state (calendar events/blocks)
 * Clean, serializable state compatible with calendar APIs
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { db, auth } from '../firebase/config';
import { collection, query, where, onSnapshot, addDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { startOfWeek } from 'date-fns';
import { generateWeeklySchedule, getWeekBlocksFromPlan, extractStableAllocations } from '../services/weeklyPlanner';
import { calculateBlockLayout } from '../services/timetableModels';
import { normalizeAnchor, normalizeTaskFromDb } from '../services/normalization';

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
  const [recurringAnchors, setRecurringAnchors] = useState([]);
  const [oneOffEvents, setOneOffEvents] = useState([]);
  const [googleCalendarEvents, setGoogleCalendarEvents] = useState([]);
  const [calendarConnection, setCalendarConnection] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState(new Map());
  const [weekStart, setWeekStart] = useState(startOfWeek(new Date(), { weekStartsOn: 1 }));
  const [loading, setLoading] = useState(true);
  const [selectedBlock, setSelectedBlock] = useState(null);
  const [editingBlock, setEditingBlock] = useState(null);
  const previousWeeklyPlanRef = useRef(null);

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
      setRecurringAnchors([]);
      setOneOffEvents([]);
      setTasks([]);
      setProjects(new Map());
      setLoading(false);
      return;
    }

    setLoading(true);
    const blocksRef = collection(db, 'timetable_blocks');
    const q = query(blocksRef, where('userId', '==', currentUser.uid));

    const unsubscribeBlocks = onSnapshot(q, (snapshot) => {
      const fetchedBlocks = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      }));
      setBlocks(fetchedBlocks);
      setLoading(false);
    });

    const unsubscribeAnchors = onSnapshot(
      query(collection(db, 'recurring_anchors'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        setRecurringAnchors(snapshot.docs.map((anchorDoc) => normalizeAnchor({ id: anchorDoc.id, ...anchorDoc.data() })));
      }
    );

    const unsubscribeEvents = onSnapshot(
      query(collection(db, 'one_off_events'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        setOneOffEvents(snapshot.docs.map((eventDoc) => ({ id: eventDoc.id, ...eventDoc.data() })));
      }
    );

    const unsubscribeTasks = onSnapshot(
      query(collection(db, 'tasks'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        setTasks(snapshot.docs.map((taskDoc) => normalizeTaskFromDb({ id: taskDoc.id, ...taskDoc.data() })));
      }
    );

    const unsubscribeProjects = onSnapshot(
      query(collection(db, 'projects'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        const projectsMap = new Map();
        snapshot.docs.forEach((projectDoc) => {
          projectsMap.set(projectDoc.id, { id: projectDoc.id, ...projectDoc.data() });
        });
        setProjects(projectsMap);
      }
    );

    return () => {
      unsubscribeBlocks();
      unsubscribeAnchors();
      unsubscribeEvents();
      unsubscribeTasks();
      unsubscribeProjects();
    };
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

  // Unified weekly schedule — single engine for Timetable + Today's Plan
  const getWeekBlocks = useCallback(() => {
    const stableAllocations = extractStableAllocations(previousWeeklyPlanRef.current);
    const weeklyPlan = generateWeeklySchedule({
      tasks,
      projects,
      weekStart,
      userBlocks: blocks,
      recurringAnchors,
      oneOffEvents,
      googleCalendarEvents,
      planFromDate: new Date(),
      stableAllocations,
    });
    previousWeeklyPlanRef.current = weeklyPlan;

    const blocksByDay = getWeekBlocksFromPlan(weeklyPlan);

    Object.keys(blocksByDay).forEach((day) => {
      blocksByDay[day] = calculateBlockLayout(blocksByDay[day]);
    });

    return blocksByDay;
  }, [blocks, recurringAnchors, oneOffEvents, googleCalendarEvents, tasks, projects, weekStart]);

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
    recurringAnchors,
    oneOffEvents,
    tasks,
    projects,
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
