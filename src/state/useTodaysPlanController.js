import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../firebase/config';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { buildBlockedRanges, generateDayPlan, mapTaskForScheduler } from '../services/dayPlanner';
import { buildZenForecast } from '../services/zenForecast';
import { completeTask, getCurrentTask, getExecutionState, getNextTask, skipTask, startTask } from '../services/executionEngine';
import { buildTaskBehaviorUpdate } from '../services/taskBehaviorEngine';
import { normalizeTaskFromDb, normalizeTimetableBlock } from '../services/normalization';
import { connectAndSyncGoogleCalendar } from '../services/googleCalendar';
import { useAppState } from './appState';

export const useTodaysPlanController = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [plan, setPlan] = useState(null);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [googleCalendarEvents, setGoogleCalendarEvents] = useState([]);
  const [calendarConnection, setCalendarConnection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [planning, setPlanning] = useState(false);
  const [calendarActionLoading, setCalendarActionLoading] = useState(false);
  const [calendarMessage, setCalendarMessage] = useState('');
  const [planMessage, setPlanMessage] = useState('');
  const currentEnergy = getCurrentEnergy(energyCheckIns);
  const { tasks } = usePriorityEngine({ currentEnergy });
  const { dispatch } = useAppState();

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  useEffect(() => {
    if (!currentUser) return undefined;
    const unsubscribers = [];
    unsubscribers.push(onSnapshot(query(collection(db, 'energy_checkins'), where('userId', '==', currentUser.uid)), (snapshot) => {
      setEnergyCheckIns(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() }))
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)));
    }));
    unsubscribers.push(onSnapshot(query(collection(db, 'google_calendar_events'), where('userId', '==', currentUser.uid)), (snapshot) => {
      setGoogleCalendarEvents(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() }))
        .filter((event) => event.sourceType === 'google_calendar'));
    }));
    const today = new Date().toISOString().split('T')[0];
    unsubscribers.push(onSnapshot(doc(db, 'daily_plans', `${currentUser.uid}_${today}`), (snapshot) => {
      setPlan(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null);
      setLoading(false);
    }));
    unsubscribers.push(onSnapshot(doc(db, 'calendar_connections', currentUser.uid), (snapshot) => {
      setCalendarConnection(snapshot.exists() ? snapshot.data() : null);
    }));
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [currentUser]);

  const timetableWithCalendar = useMemo(() => {
    const workBreak = (plan?.timetable || []).map((item) => ({ ...normalizeTimetableBlock(item), sourceType: item.type }));
    const calendarBlocks = googleCalendarEvents.map((event, index) => normalizeTimetableBlock({
      id: event.id || `calendar-${index}`,
      taskId: null,
      name: event.title,
      startMinutes: (new Date(event.start).getHours() * 60) + new Date(event.start).getMinutes(),
      endMinutes: (new Date(event.end).getHours() * 60) + new Date(event.end).getMinutes(),
      type: 'unscheduled',
      sourceType: 'calendar',
      priority: 0,
      difficulty: 'low',
    }));
    return [...workBreak, ...calendarBlocks].sort((a, b) => a.startMinutes - b.startMinutes);
  }, [plan?.timetable, googleCalendarEvents]);

  const timetableSig = useMemo(
    () =>
      timetableWithCalendar
        .map((item) => `${item.name}:${item.startMinutes}:${item.endMinutes}:${item.taskId || ''}`)
        .join('|'),
    [timetableWithCalendar]
  );

  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;
  const lastTimetableSigRef = useRef('');

  useEffect(() => {
    if (lastTimetableSigRef.current === timetableSig) return;
    lastTimetableSigRef.current = timetableSig;

    dispatchRef.current({ type: 'SET_SCHEDULE', payload: timetableWithCalendar });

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
    const engineState = getExecutionState();
    dispatchRef.current({
      type: 'SET_EXECUTION_STATE',
      payload: {
        ...engineState,
        executionState: { ...baseState, ...engineState.executionState },
      },
    });
  }, [timetableSig, timetableWithCalendar]);

  const nextBestTask = useMemo(() => {
    const nowMinutes = (new Date().getHours() * 60) + new Date().getMinutes();
    return timetableWithCalendar.find((item) => item.type === 'scheduled' && item.endMinutes >= nowMinutes) ||
      timetableWithCalendar.find((item) => item.type === 'scheduled') || null;
  }, [timetableWithCalendar]);

  const forecast = useMemo(() => buildZenForecast({
    currentEnergy,
    tasks,
    commitments: googleCalendarEvents,
    now: new Date(),
  }), [currentEnergy, tasks, googleCalendarEvents]);

  const planDay = async () => {
    if (!currentUser) return;
    setPlanning(true);
    setPlanMessage('');
    const schedulerTasks = tasks.filter((task) => !task.completed).map(mapTaskForScheduler);
    if (schedulerTasks.length === 0) {
      setPlanMessage('Add at least one task to plan your day.');
      setPlanning(false);
      return;
    }
    try {
      const response = await generateDayPlan({
        tasks: schedulerTasks,
        blockedTimes: buildBlockedRanges(googleCalendarEvents),
        peakHours: currentEnergy === 'high' ? ['09:00-12:00'] : currentEnergy === 'low' ? ['14:00-17:00'] : ['10:00-12:00', '15:00-17:00'],
      });
      const today = new Date().toISOString().split('T')[0];
      const payload = { userId: currentUser.uid, generatedAt: new Date().toISOString(), ...response };
      await setDoc(doc(db, 'daily_plans', `${currentUser.uid}_${today}`), payload, { merge: true });
      setPlan({ id: `${currentUser.uid}_${today}`, ...payload });
      setPlanMessage(response.strategy?.overload ? response.strategy.recommendation : 'Plan ready. Start your first focus block.');
      dispatch({ type: 'SET_ACTION_CUE', payload: { type: 'next', label: 'Review your first block' } });
    } finally {
      setPlanning(false);
    }
  };

  const syncCalendar = async () => {
    if (!currentUser) return;
    setCalendarActionLoading(true);
    try {
      const result = await connectAndSyncGoogleCalendar(currentUser);
      setCalendarMessage(`Synced ${result.importedCount} events from Google Calendar.`);
    } finally {
      setCalendarActionLoading(false);
    }
  };

  const startTaskExecution = (taskId, label) => {
    const engineState = startTask(taskId);
    dispatch({ type: 'SET_EXECUTION_STATE', payload: engineState });
    dispatch({ type: 'SET_ACTION_CUE', payload: { type: 'current', label } });
  };

  const startFromBlock = (block) => {
    const task = tasks.map(normalizeTaskFromDb).find((item) => item.id === block.taskId || item.title === block.name);
    if (!task) return null;
    startTaskExecution(task.id, task.title);
    return task;
  };

  const resolveTaskExecution = async (task) => {
    if (!task) return;
    const completed = task.sessionOutcome !== 'partial';
    const engineState = completed ? completeTask(task.id) : skipTask(task.id);
    dispatch({ type: 'SET_EXECUTION_STATE', payload: engineState });
    dispatch({
      type: 'SET_ACTION_CUE',
      payload: engineState.nextTaskId ? { type: 'next', label: engineState.executionState?.[engineState.nextTaskId]?.title || 'Next task' } : null,
    });
    await updateDoc(doc(db, 'tasks', task.id), {
      ...buildTaskBehaviorUpdate(task, completed ? 'complete' : 'delay', completed ? {} : { delayMinutes: 30 }),
      completed,
      completedAt: completed ? new Date().toISOString() : null,
    });
  };

  return {
    loading,
    planning,
    calendarActionLoading,
    calendarConnection,
    calendarMessage,
    planMessage,
    timetableWithCalendar,
    forecast,
    nextBestTask,
    currentEnergy,
    planDay,
    syncCalendar,
    startFromBlock,
    resolveTaskExecution,
  };
};

