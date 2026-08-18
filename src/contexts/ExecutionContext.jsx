/**
 * Global execution schedule + block awareness provider.
 *
 * Single source of truth for ExecutionBlocks consumed by Timetable,
 * Today's Plan, and Pomodoro.
 *
 * @module contexts/ExecutionContext
 */

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { startOfWeek } from 'date-fns';
import { auth, db } from '../firebase/config';
import { useExecutionSchedule } from '../hooks/useExecutionSchedule';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { deriveExecutionBlockAwareness } from '../execution/adapters/executionBlockAwareness.js';
import { getCurrentTask, getExecutionState, getNextTask } from '../services/executionEngine';
import { normalizeAnchor, normalizeTaskFromDb, normalizeTimetableBlock } from '../services/normalization';
import { syncScheduledPlacements } from '../services/syncScheduledPlacements';
import { toLocalDateKey } from '../services/dayPlanner';
import { calculateBlockLayout } from '../services/timetableModels';
import { useAppState } from '../state/appState';
import {
  loadSchedulingPreferences,
  schedulingPreferencesToEngineSettings,
  SCHEDULING_PREFERENCES_CHANGED_EVENT,
} from '../services/schedulingPreferences';
import { usePomodoro } from './PomodoroContext';

const ExecutionContext = createContext(null);

export const useExecution = () => {
  const ctx = useContext(ExecutionContext);
  if (!ctx) throw new Error('useExecution must be used within ExecutionProvider');
  return ctx;
};

export const ExecutionProvider = ({ children }) => {
  const { dispatch } = useAppState();
  const { isRunning, currentSessionType } = usePomodoro();

  const [currentUser, setCurrentUser] = useState(null);
  const [weekStart, setWeekStart] = useState(startOfWeek(new Date(), { weekStartsOn: 1 }));
  const [userBlocks, setUserBlocks] = useState([]);
  const [recurringAnchors, setRecurringAnchors] = useState([]);
  const [oneOffEvents, setOneOffEvents] = useState([]);
  const [googleCalendarEvents, setGoogleCalendarEvents] = useState([]);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [schedulingPreferences, setSchedulingPreferences] = useState(() => loadSchedulingPreferences());
  const [nowTick, setNowTick] = useState(() => Date.now());

  const lastPlacementSyncRef = useRef('');
  const lastTimetableSigRef = useRef('');
  const lastBlockAwarenessSigRef = useRef('');

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  useEffect(() => {
    const reloadSchedulingPreferences = () => {
      setSchedulingPreferences(loadSchedulingPreferences());
    };

    window.addEventListener(SCHEDULING_PREFERENCES_CHANGED_EVENT, reloadSchedulingPreferences);
    return () => {
      window.removeEventListener(SCHEDULING_PREFERENCES_CHANGED_EVENT, reloadSchedulingPreferences);
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setUserBlocks([]);
      setRecurringAnchors([]);
      setOneOffEvents([]);
      setGoogleCalendarEvents([]);
      setEnergyCheckIns([]);
      return undefined;
    }

    const unsubscribers = [
      onSnapshot(query(collection(db, 'timetable_blocks'), where('userId', '==', currentUser.uid)), (snapshot) => {
        setUserBlocks(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() })));
      }),
      onSnapshot(query(collection(db, 'recurring_anchors'), where('userId', '==', currentUser.uid)), (snapshot) => {
        setRecurringAnchors(snapshot.docs.map((docRef) => normalizeAnchor({ id: docRef.id, ...docRef.data() })));
      }),
      onSnapshot(query(collection(db, 'one_off_events'), where('userId', '==', currentUser.uid)), (snapshot) => {
        setOneOffEvents(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() })));
      }),
      onSnapshot(query(collection(db, 'google_calendar_events'), where('userId', '==', currentUser.uid)), (snapshot) => {
        setGoogleCalendarEvents(snapshot.docs
          .map((docRef) => ({ id: docRef.id, ...docRef.data() }))
          .filter((event) => event.sourceType === 'google_calendar'));
      }),
      onSnapshot(query(collection(db, 'energy_checkins'), where('userId', '==', currentUser.uid)), (snapshot) => {
        setEnergyCheckIns(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() }))
          .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)));
      }),
    ];

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [currentUser]);

  const currentEnergy = getCurrentEnergy(energyCheckIns);
  const { tasks, projects, recentSessions } = usePriorityEngine({ currentEnergy });

  const targetDate = useMemo(() => new Date(), [nowTick]);
  const todayKey = toLocalDateKey(targetDate);

  const engineSettings = useMemo(
    () => schedulingPreferencesToEngineSettings(schedulingPreferences),
    [schedulingPreferences],
  );

  const peakHours = useMemo(() => {
    if (currentEnergy === 'high') return ['09:00-12:00'];
    if (currentEnergy === 'low') return ['14:00-17:00'];
    return ['10:00-12:00', '15:00-17:00'];
  }, [currentEnergy]);

  const scheduleInput = useMemo(() => ({
    tasks,
    projects,
    targetDate,
    weekStart,
    userBlocks,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
    peakHours,
    currentEnergy,
    energyCheckIns,
    pomodoroSessions: recentSessions,
    userId: currentUser?.uid,
    settings: engineSettings,
  }), [
    tasks,
    projects,
    targetDate,
    weekStart,
    userBlocks,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
    peakHours,
    currentEnergy,
    energyCheckIns,
    recentSessions,
    currentUser?.uid,
    engineSettings,
  ]);

  const executionSchedule = useExecutionSchedule(scheduleInput);

  const timeline = executionSchedule?.timeline ?? null;
  const daySchedule = executionSchedule?.daySchedule ?? null;
  const weeklyPlan = executionSchedule?.weeklyPlan ?? null;
  const scheduleExplainability = executionSchedule?.explainability ?? null;

  const timetableWithCalendar = useMemo(
    () => (daySchedule?.timetable ?? []).map((item) => normalizeTimetableBlock(item)),
    [daySchedule]
  );

  const weekBlocks = useMemo(() => {
    if (!executionSchedule?.weekBlocks) return {};
    const blocksByDay = { ...executionSchedule.weekBlocks };
    Object.keys(blocksByDay).forEach((day) => {
      blocksByDay[day] = calculateBlockLayout(blocksByDay[day]);
    });
    return blocksByDay;
  }, [executionSchedule]);

  const blockAwareness = useMemo(() => deriveExecutionBlockAwareness({
    timeline,
    dateKey: todayKey,
  }), [timeline, todayKey, nowTick]);

  const tasksById = useMemo(() => {
    const map = new Map();
    for (const task of tasks) {
      map.set(task.id, normalizeTaskFromDb(task));
    }
    return map;
  }, [tasks]);

  const getTaskById = useMemo(() => (taskId) => tasksById.get(taskId) ?? null, [tasksById]);

  const currentTask = useMemo(() => {
    const block = blockAwareness.currentBlock;
    if (block?.taskId) return getTaskById(block.taskId);
    return null;
  }, [blockAwareness.currentBlock, getTaskById]);

  const nextTask = useMemo(() => {
    const block = blockAwareness.nextBlock;
    if (block?.taskId) return getTaskById(block.taskId);
    return null;
  }, [blockAwareness.nextBlock, getTaskById]);

  const scheduledNow = Boolean(blockAwareness.currentBlock?.taskId);

  useEffect(() => {
    const sig = JSON.stringify(blockAwareness);
    if (sig === lastBlockAwarenessSigRef.current) return;
    lastBlockAwarenessSigRef.current = sig;
    dispatch({ type: 'SET_BLOCK_AWARENESS', payload: blockAwareness });
  }, [blockAwareness, dispatch]);

  const lastSessionPhaseRef = useRef(null);
  useEffect(() => {
    if (!isRunning) {
      lastSessionPhaseRef.current = null;
      return;
    }
    const phase = currentSessionType === 'focus' ? 'working' : 'break';
    if (lastSessionPhaseRef.current === phase) return;
    lastSessionPhaseRef.current = phase;
    dispatch({
      type: 'SET_SESSION',
      payload: { phase },
    });
  }, [isRunning, currentSessionType, dispatch]);

  const timetableSig = useMemo(
    () => timetableWithCalendar
      .map((item) => `${item.name}:${item.startMinutes}:${item.endMinutes}:${item.taskId || ''}`)
      .join('|'),
    [timetableWithCalendar]
  );

  useEffect(() => {
    if (lastTimetableSigRef.current === timetableSig) return;
    lastTimetableSigRef.current = timetableSig;

    dispatch({ type: 'SET_SCHEDULE', payload: timetableWithCalendar });

    const baseState = {};
    timetableWithCalendar
      .filter((item) => item.type === 'scheduled' && item.taskId)
      .forEach((item) => {
        if (!baseState[item.taskId]) {
          baseState[item.taskId] = {
            id: item.taskId,
            title: item.name,
            status: 'pending',
            startedAt: null,
            completedAt: null,
          };
        }
      });

    getCurrentTask(timetableWithCalendar, { executionState: baseState });
    getNextTask(timetableWithCalendar, { executionState: baseState });
    dispatch({
      type: 'SET_EXECUTION_STATE',
      payload: {
        ...getExecutionState(),
        executionState: { ...baseState, ...getExecutionState().executionState },
      },
    });
  }, [timetableSig, timetableWithCalendar, dispatch]);

  useEffect(() => {
    if (!currentUser || !timeline || !tasks.length) return undefined;

    const placements = timeline.blocks
      .filter((block) => block.taskId && block.type === 'TASK')
      .map((block) => `${block.taskId}:${block.dateKey}:${block.startMinutes}:${block.endMinutes}`)
      .sort()
      .join('|');

    if (!placements || placements === lastPlacementSyncRef.current) return undefined;
    lastPlacementSyncRef.current = placements;

    let cancelled = false;
    syncScheduledPlacements({ timeline, tasks, userId: currentUser.uid }).catch((error) => {
      if (!cancelled) console.error('Error syncing scheduled placements:', error);
    });

    return () => {
      cancelled = true;
    };
  }, [currentUser, timeline, tasks]);

  const value = useMemo(() => ({
    currentUser,
    tasks,
    projects,
    recentSessions,
    currentEnergy,
    timeline,
    daySchedule,
    weeklyPlan,
    weekBlocks,
    timetableWithCalendar,
    scheduleExplainability,
    executionSchedule,
    blockAwareness,
    currentTask,
    nextTask,
    scheduledNow,
    weekStart,
    setWeekStart,
    getTaskById,
    userBlocks,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
  }), [
    currentUser,
    tasks,
    projects,
    recentSessions,
    currentEnergy,
    timeline,
    daySchedule,
    weeklyPlan,
    weekBlocks,
    timetableWithCalendar,
    scheduleExplainability,
    executionSchedule,
    blockAwareness,
    currentTask,
    nextTask,
    scheduledNow,
    weekStart,
    getTaskById,
    userBlocks,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
  ]);

  return (
    <ExecutionContext.Provider value={value}>
      {children}
    </ExecutionContext.Provider>
  );
};
