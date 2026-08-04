import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../firebase/config';
import { usePriorityEngine } from '../hooks/usePriorityEngine';
import { getCurrentEnergy } from '../services/energyAwareness';
import { buildDayCommitmentEvents } from '../services/scheduleCommitments';
import { generateSchedule, toLocalDateKey } from '../services/dayPlanner';
import { startOfWeek } from 'date-fns';
import { buildZenForecast } from '../services/zenForecast';
import { completeTask, getCurrentTask, getExecutionState, getNextTask, skipTask, startTask } from '../services/executionEngine';
import { buildTaskBehaviorUpdate } from '../services/taskBehaviorEngine';
import { normalizeAnchor, normalizeTaskFromDb, normalizeTimetableBlock } from '../services/normalization';
import { connectAndSyncGoogleCalendar, refreshGoogleCalendar } from '../services/googleCalendar';
import { useAppState } from './appState';

export const useTodaysPlanController = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [plan, setPlan] = useState(null);
  const [energyCheckIns, setEnergyCheckIns] = useState([]);
  const [googleCalendarEvents, setGoogleCalendarEvents] = useState([]);
  const [recurringAnchors, setRecurringAnchors] = useState([]);
  const [oneOffEvents, setOneOffEvents] = useState([]);
  const [calendarConnection, setCalendarConnection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [planning, setPlanning] = useState(false);
  const [calendarActionLoading, setCalendarActionLoading] = useState(false);
  const [calendarMessage, setCalendarMessage] = useState('');
  const [planMessage, setPlanMessage] = useState('');
  const currentEnergy = getCurrentEnergy(energyCheckIns);
  const { tasks, projects } = usePriorityEngine({ currentEnergy });
  const { dispatch } = useAppState();

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  useEffect(() => {
    if (!currentUser) {
      setPlan(null);
      setLoading(false);
      return undefined;
    }
    const unsubscribers = [];
    unsubscribers.push(onSnapshot(query(collection(db, 'energy_checkins'), where('userId', '==', currentUser.uid)), (snapshot) => {
      setEnergyCheckIns(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() }))
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)));
    }));
    unsubscribers.push(onSnapshot(query(collection(db, 'google_calendar_events'), where('userId', '==', currentUser.uid)), (snapshot) => {
      setGoogleCalendarEvents(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() }))
        .filter((event) => event.sourceType === 'google_calendar'));
    }));
    unsubscribers.push(onSnapshot(query(collection(db, 'recurring_anchors'), where('userId', '==', currentUser.uid)), (snapshot) => {
      setRecurringAnchors(snapshot.docs.map((docRef) => normalizeAnchor({ id: docRef.id, ...docRef.data() })));
    }));
    unsubscribers.push(onSnapshot(query(collection(db, 'one_off_events'), where('userId', '==', currentUser.uid)), (snapshot) => {
      setOneOffEvents(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() })));
    }));
    const planDate = toLocalDateKey(new Date());
    unsubscribers.push(onSnapshot(doc(db, 'daily_plans', `${currentUser.uid}_${planDate}`), (snapshot) => {
      setPlan(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null);
      setLoading(false);
    }));
    unsubscribers.push(onSnapshot(doc(db, 'calendar_connections', currentUser.uid), (snapshot) => {
      setCalendarConnection(snapshot.exists() ? snapshot.data() : null);
    }));
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [currentUser]);

  const commitmentEvents = useMemo(() => buildDayCommitmentEvents({
    targetDate: new Date(),
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
  }), [recurringAnchors, oneOffEvents, googleCalendarEvents]);

  const planTargetDate = new Date();
  const weekStartForPlan = startOfWeek(planTargetDate, { weekStartsOn: 1 });

  const liveSchedule = useMemo(() => generateSchedule({
    tasks,
    projects,
    targetDate: planTargetDate,
    weekStart: weekStartForPlan,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
    peakHours: currentEnergy === 'high' ? ['09:00-12:00'] : currentEnergy === 'low' ? ['14:00-17:00'] : ['10:00-12:00', '15:00-17:00'],
    autoPlanTomorrow: false,
  }), [tasks, projects, commitmentEvents, currentEnergy, recurringAnchors, oneOffEvents, googleCalendarEvents, planTargetDate, weekStartForPlan]);

  const timetableWithCalendar = useMemo(() =>
    liveSchedule.timetable.map((item) => normalizeTimetableBlock(item)),
  [liveSchedule]);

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
    commitments: commitmentEvents,
    now: new Date(),
  }), [currentEnergy, tasks, commitmentEvents]);

  const planDay = async () => {
    if (!currentUser) return;
    setPlanning(true);
    setPlanMessage('');
    const activeTasks = tasks.filter((task) => !task.completed && task.status !== 'completed');
    if (activeTasks.length === 0) {
      setPlanMessage('Add at least one task to plan your day.');
      setPlanning(false);
      return;
    }
    try {
      const response = generateSchedule({
        tasks,
        projects,
        targetDate: new Date(),
        weekStart: startOfWeek(new Date(), { weekStartsOn: 1 }),
        recurringAnchors,
        oneOffEvents,
        googleCalendarEvents,
        peakHours: currentEnergy === 'high' ? ['09:00-12:00'] : currentEnergy === 'low' ? ['14:00-17:00'] : ['10:00-12:00', '15:00-17:00'],
        autoPlanTomorrow: false,
      });
      const planDate = response.date || toLocalDateKey(new Date());
      const payload = { userId: currentUser.uid, generatedAt: new Date().toISOString(), ...response };
      await setDoc(doc(db, 'daily_plans', `${currentUser.uid}_${planDate}`), payload, { merge: true });
      setPlan({ id: `${currentUser.uid}_${planDate}`, ...payload });
      setPlanMessage(response.strategy?.recommendation || 'Plan ready. Start your first focus block.');
      dispatch({ type: 'SET_ACTION_CUE', payload: { type: 'next', label: 'Review your first block' } });
    } catch (error) {
      console.error('Error planning day:', error);
      setPlanMessage(error.message || 'Could not generate a plan. Your commitments are still visible.');
    } finally {
      setPlanning(false);
    }
  };

  const syncCalendar = async () => {
    if (!currentUser) return;
    setCalendarActionLoading(true);
    setCalendarMessage(calendarConnection?.status === 'connected' ? 'Syncing calendar...' : '');
    try {
      const result = calendarConnection?.status === 'connected'
        ? await refreshGoogleCalendar(currentUser)
        : await connectAndSyncGoogleCalendar(currentUser);
      setCalendarMessage(calendarConnection?.status === 'connected'
        ? `Calendar updated. ${result.importedCount} events synced.`
        : `Calendar connected. ${result.importedCount} events imported.`);
    } catch (error) {
      console.error('Error syncing calendar:', error);
      setCalendarMessage(error.message || 'Could not sync Google Calendar.');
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
    scheduleDiagnostics: liveSchedule.diagnostics,
    scheduleWarnings: liveSchedule.warnings,
    blockedTasks: liveSchedule.blockedTasks,
    unscheduledTasks: liveSchedule.unscheduledTasks || liveSchedule.weeklyPlan?.unscheduledTasks || [],
    weeklyPlan: liveSchedule.weeklyPlan,
    planDate: liveSchedule.date,
    forecast,
    nextBestTask,
    currentEnergy,
    planDay,
    syncCalendar,
    startFromBlock,
    resolveTaskExecution,
  };
};
