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
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { startOfWeek } from 'date-fns';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { useExecutionSchedule } from '../hooks/useExecutionSchedule';
import { resolveScheduleClock, scheduleClockKey } from '../execution/engine/scheduleClock.js';
import { useLocalDateKey } from '../hooks/useLocalDateKey';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { deriveExecutionBlockAwareness } from '../execution/adapters/executionBlockAwareness.js';
import { getCurrentTask, getExecutionState, getNextTask } from '../services/executionEngine';
import { enrichBlocksWithProjectColor } from '../services/projectColor';
import { normalizeAnchor, normalizeTaskFromDb, normalizeTimetableBlock } from '../services/normalization';
import { syncScheduledPlacements } from '../services/syncScheduledPlacements';
import { toLocalDateKey } from '../services/dayPlanner';
import { calculateBlockLayout, overlayUserBlockOnScheduledBlock } from '../services/timetableModels';
import { useAppState } from '../state/appState';
import {
  loadSchedulingPreferences,
  schedulingPreferencesToEngineSettings,
  SCHEDULING_PREFERENCES_CHANGED_EVENT,
} from '../services/schedulingPreferences';
import { AUTH_UID_CHANGED_EVENT } from '../services/authSession';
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
  const [microsoftCalendarEvents, setMicrosoftCalendarEvents] = useState([]);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [schedulingPreferences, setSchedulingPreferences] = useState(() => loadSchedulingPreferences());
  const [nowTick, setNowTick] = useState(() => Date.now());

  const lastPlacementSyncRef = useRef('');
  const placementSyncGenerationRef = useRef(0);
  const lastTimetableSigRef = useRef('');
  const lastBlockAwarenessSigRef = useRef('');
  const followingLiveWeekRef = useRef(true);
  const localDateKey = useLocalDateKey();

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  useEffect(() => {
    const reloadSchedulingPreferences = () => {
      setSchedulingPreferences(loadSchedulingPreferences());
    };

    window.addEventListener(SCHEDULING_PREFERENCES_CHANGED_EVENT, reloadSchedulingPreferences);
    window.addEventListener(AUTH_UID_CHANGED_EVENT, reloadSchedulingPreferences);
    return () => {
      window.removeEventListener(SCHEDULING_PREFERENCES_CHANGED_EVENT, reloadSchedulingPreferences);
      window.removeEventListener(AUTH_UID_CHANGED_EVENT, reloadSchedulingPreferences);
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const uid = currentUser?.uid;
    setUserBlocks([]);
    setRecurringAnchors([]);
    setOneOffEvents([]);
    setGoogleCalendarEvents([]);
    setMicrosoftCalendarEvents([]);
    setEnergyCheckIns([]);
    lastPlacementSyncRef.current = '';
    placementSyncGenerationRef.current += 1;
    lastTimetableSigRef.current = '';
    lastBlockAwarenessSigRef.current = '';
    if (!uid) {
      return undefined;
    }

    const unsubscribers = [
      onSnapshot(query(collection(db, 'timetable_blocks'), where('userId', '==', uid)), (snapshot) => {
        setUserBlocks(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() })));
      }),
      onSnapshot(query(collection(db, 'recurring_anchors'), where('userId', '==', uid)), (snapshot) => {
        setRecurringAnchors(snapshot.docs.map((docRef) => normalizeAnchor({ id: docRef.id, ...docRef.data() })));
      }),
      onSnapshot(query(collection(db, 'one_off_events'), where('userId', '==', uid)), (snapshot) => {
        setOneOffEvents(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() })));
      }),
      onSnapshot(query(collection(db, 'google_calendar_events'), where('userId', '==', uid)), (snapshot) => {
        setGoogleCalendarEvents(snapshot.docs
          .map((docRef) => ({ id: docRef.id, ...docRef.data() }))
          .filter((event) => event.sourceType === 'google_calendar'));
      }),
      onSnapshot(query(collection(db, 'microsoft_calendar_events'), where('userId', '==', uid)), (snapshot) => {
        setMicrosoftCalendarEvents(snapshot.docs
          .map((docRef) => ({ id: docRef.id, ...docRef.data() }))
          .filter((event) => event.sourceType === 'microsoft_calendar' || event.sourceType === 'outlook'));
      }),
      onSnapshot(query(collection(db, 'energy_checkins'), where('userId', '==', uid)), (snapshot) => {
        setEnergyCheckIns(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() }))
          .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)));
      }),
    ];

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [currentUser?.uid]);

  const currentEnergy = getCurrentEnergy(energyCheckIns);
  const { tasks, projects, recentSessions, sessionHistory } = usePriorityEngine({ currentEnergy });

  const scheduleClockId = scheduleClockKey(resolveScheduleClock({ localDateKey, nowMs: nowTick }));
  const targetDate = useMemo(
    () => resolveScheduleClock({ localDateKey, nowMs: nowTick }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- identity follows the scheduling interval, not each tick
    [scheduleClockId],
  );

  useEffect(() => {
    const liveWeekStart = startOfWeek(targetDate, { weekStartsOn: 1 });
    if (followingLiveWeekRef.current) {
      setWeekStart(liveWeekStart);
    }
  }, [localDateKey, targetDate]);

  const engineSettings = useMemo(
    () => schedulingPreferencesToEngineSettings(schedulingPreferences),
    [schedulingPreferences],
  );

  const todayKey = localDateKey;

  const setWeekStartFromUser = useCallback((next) => {
    const nextDate = next instanceof Date ? next : new Date(next);
    const liveWeekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
    followingLiveWeekRef.current = toLocalDateKey(nextDate) === toLocalDateKey(liveWeekStart);
    setWeekStart(nextDate);
  }, []);

  const hasEnergyCheckIns = (energyCheckIns?.length ?? 0) > 0;
  // getCurrentEnergy reports 'medium' when there are no check-ins at all; that
  // default must not invent peak windows the scheduler then waits for.
  const peakHours = useMemo(() => {
    if (!hasEnergyCheckIns) return [];
    if (currentEnergy === 'high') return ['09:00-12:00'];
    if (currentEnergy === 'low') return ['14:00-17:00'];
    return ['10:00-12:00', '15:00-17:00'];
  }, [currentEnergy, hasEnergyCheckIns]);

  const scheduleInput = useMemo(() => ({
    tasks,
    projects,
    targetDate,
    weekStart,
    userBlocks,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
    microsoftCalendarEvents,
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
    microsoftCalendarEvents,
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

  const tasksById = useMemo(() => {
    const map = new Map();
    for (const task of tasks) {
      map.set(task.id, normalizeTaskFromDb(task));
    }
    return map;
  }, [tasks]);

  const timetableWithCalendar = useMemo(
    () => enrichBlocksWithProjectColor(
      (daySchedule?.timetable ?? []).map((item) => normalizeTimetableBlock(item)),
      projects,
      tasksById
    ),
    [daySchedule, projects, tasksById]
  );

  const weekBlocks = useMemo(() => {
    if (!executionSchedule?.weekBlocks) return {};
    const userBlocksById = new Map(userBlocks.map((block) => [String(block.id), block]));
    const blocksByDay = { ...executionSchedule.weekBlocks };
    Object.keys(blocksByDay).forEach((day) => {
      const enriched = enrichBlocksWithProjectColor(blocksByDay[day], projects, tasksById)
        .map((block) => {
          const commitmentId = block.commitmentId
            ? String(block.commitmentId).replace(/--d\d+$/, '')
            : null;
          const userBlock = (commitmentId && userBlocksById.get(commitmentId))
            || (block.id && userBlocksById.get(String(block.id).replace(/--d\d+$/, '')));
          if (!userBlock) return block;
          return overlayUserBlockOnScheduledBlock(block, userBlock);
        });
      blocksByDay[day] = calculateBlockLayout(enriched);
    });
    return blocksByDay;
  }, [executionSchedule, projects, tasksById, userBlocks]);

  const blockAwareness = useMemo(() => deriveExecutionBlockAwareness({
    timeline,
    dateKey: todayKey,
  }), [timeline, todayKey, nowTick]);

  const applyLocalCommitmentUpdate = useCallback((patch) => {
    if (!patch) return;
    if (patch.recurringAnchor?.id) {
      setRecurringAnchors((previous) => previous.map((item) => (
        String(item.id) === String(patch.recurringAnchor.id)
          ? normalizeAnchor({ ...item, ...patch.recurringAnchor })
          : item
      )));
    }
    if (patch.userBlock?.id) {
      setUserBlocks((previous) => previous.map((item) => (
        String(item.id) === String(patch.userBlock.id)
          ? { ...item, ...patch.userBlock }
          : item
      )));
    }
  }, []);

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
    const generation = placementSyncGenerationRef.current + 1;
    placementSyncGenerationRef.current = generation;
    syncScheduledPlacements({
      timeline,
      tasks,
      userId: currentUser.uid,
      isStale: () => generation !== placementSyncGenerationRef.current,
    }).catch((error) => {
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
    sessionHistory,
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
    setWeekStart: setWeekStartFromUser,
    getTaskById,
    userBlocks,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
    microsoftCalendarEvents,
    applyLocalCommitmentUpdate,
  }), [
    currentUser,
    tasks,
    projects,
    recentSessions,
    sessionHistory,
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
    setWeekStartFromUser,
    getTaskById,
    userBlocks,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
    microsoftCalendarEvents,
    applyLocalCommitmentUpdate,
  ]);

  return (
    <ExecutionContext.Provider value={value}>
      {children}
    </ExecutionContext.Provider>
  );
};
