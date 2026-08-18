import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../firebase/config';
import { buildDayCommitmentEvents } from '../services/scheduleCommitments';
import { generateSchedule, toLocalDateKey } from '../services/dayPlanner';
import { buildZenForecast } from '../services/zenForecast';
import { startTask } from '../services/executionEngine';
import { normalizeAnchor } from '../services/normalization';
import { connectAndSyncGoogleCalendar, refreshGoogleCalendar } from '../services/googleCalendar';
import { useAppState } from './appState';
import { useExecution } from '../contexts/ExecutionContext';
import { useExecutionActions } from '../hooks/useExecutionActions';
import { isExecutableTaskBlock } from '../execution/adapters/blockSemantics.js';

export const useTodaysPlanController = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [plan, setPlan] = useState(null);
  const [googleCalendarEvents, setGoogleCalendarEvents] = useState([]);
  const [recurringAnchors, setRecurringAnchors] = useState([]);
  const [oneOffEvents, setOneOffEvents] = useState([]);
  const [calendarConnection, setCalendarConnection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [planning, setPlanning] = useState(false);
  const [calendarActionLoading, setCalendarActionLoading] = useState(false);
  const [calendarMessage, setCalendarMessage] = useState('');
  const [planMessage, setPlanMessage] = useState('');

  const { dispatch } = useAppState();
  const { completeActiveTask } = useExecutionActions();
  const {
    tasks,
    currentEnergy,
    timetableWithCalendar,
    daySchedule,
    weeklyPlan,
    scheduleExplainability,
    blockAwareness,
    currentTask,
    nextTask,
    getTaskById,
    projects,
  } = useExecution();

  useEffect(() => onAuthStateChanged(auth, setCurrentUser), []);

  useEffect(() => {
    if (!currentUser) {
      setPlan(null);
      setLoading(false);
      return undefined;
    }

    const unsubscribers = [];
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

  const scheduleDiagnostics = daySchedule?.diagnostics ?? {};
  const scheduleWarnings = daySchedule?.warnings ?? [];
  const blockedTasks = daySchedule?.blockedTasks ?? [];
  const unscheduledTasks = daySchedule?.unscheduledTasks ?? weeklyPlan?.unscheduledTasks ?? [];

  const nextBestTask = useMemo(() => {
    if (blockAwareness.nextBlock?.taskId) {
      const task = getTaskById(blockAwareness.nextBlock.taskId);
      if (task) {
        return {
          ...blockAwareness.nextBlock,
          taskId: task.id,
          name: task.title,
        };
      }
    }

    const nowMinutes = blockAwareness.nowMinutes;
    return timetableWithCalendar.find((item) => isExecutableTaskBlock(item) && item.endMinutes >= nowMinutes)
      || timetableWithCalendar.find((item) => isExecutableTaskBlock(item))
      || null;
  }, [blockAwareness, getTaskById, timetableWithCalendar]);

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
    try {
      const result = generateSchedule({
        tasks,
        projects,
        targetDate: new Date(),
      });
      const planDate = toLocalDateKey(new Date());
      await setDoc(doc(db, 'daily_plans', `${currentUser.uid}_${planDate}`), {
        userId: currentUser.uid,
        date: planDate,
        generatedAt: new Date().toISOString(),
        timetable: result.timetable,
        diagnostics: result.diagnostics,
      }, { merge: true });
      setPlanMessage('Day plan refreshed.');
    } catch (error) {
      console.error('Error planning day:', error);
      setPlanMessage('Could not refresh the plan.');
    } finally {
      setPlanning(false);
    }
  };

  const syncCalendar = async () => {
    if (!currentUser) return;
    setCalendarActionLoading(true);
    setCalendarMessage('');
    try {
      if (calendarConnection?.status === 'connected') {
        await refreshGoogleCalendar(currentUser.uid);
        setCalendarMessage('Calendar synced.');
      } else {
        await connectAndSyncGoogleCalendar(currentUser.uid);
        setCalendarMessage('Google Calendar connected.');
      }
    } catch (error) {
      console.error('Calendar sync failed:', error);
      setCalendarMessage('Calendar sync failed.');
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
    const task = block?.taskId ? getTaskById(block.taskId) : null;
    if (!task) return null;
    startTaskExecution(task.id, task.title);
    return task;
  };

  const resolveTaskExecution = async (task) => {
    if (!task) return;
    await completeActiveTask(task, { completed: task.sessionOutcome !== 'partial' });
  };

  return {
    loading,
    planning,
    calendarActionLoading,
    calendarConnection,
    calendarMessage,
    planMessage,
    timetableWithCalendar,
    executionTimeline: null,
    scheduleExplainability,
    scheduleDiagnostics,
    scheduleWarnings,
    blockedTasks,
    unscheduledTasks,
    weeklyPlan,
    planDate: toLocalDateKey(new Date()),
    forecast,
    nextBestTask,
    currentTask,
    nextTask,
    blockAwareness,
    currentEnergy,
    planDay,
    syncCalendar,
    startFromBlock,
    resolveTaskExecution,
    tasks,
  };
};
