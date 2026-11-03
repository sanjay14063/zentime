import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../firebase/config';
import { buildDayCommitmentEvents } from '../services/scheduleCommitments';
import { generateSchedule, toLocalDateKey } from '../services/dayPlanner';
import { buildZenForecast } from '../services/zenForecast';
import { startTask } from '../services/executionEngine';
import { normalizeAnchor } from '../services/normalization';
import { useAppState } from './appState';
import { useExecution } from '../contexts/ExecutionContext';
import { useLocalDateKey } from '../hooks/useLocalDateKey';
import { useExecutionActions } from '../hooks/useExecutionActions';
import { isExecutableTaskBlock } from '../execution/adapters/blockSemantics.js';

export const useTodaysPlanController = () => {
  const [currentUser, setCurrentUser] = useState(null);
  const [plan, setPlan] = useState(null);
  const [googleCalendarEvents, setGoogleCalendarEvents] = useState([]);
  const [microsoftCalendarEvents, setMicrosoftCalendarEvents] = useState([]);
  const [recurringAnchors, setRecurringAnchors] = useState([]);
  const [oneOffEvents, setOneOffEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [planning, setPlanning] = useState(false);
  const [planMessage, setPlanMessage] = useState('');

  const localDateKey = useLocalDateKey();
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
    const uid = currentUser?.uid;
    setPlan(null);
    setGoogleCalendarEvents([]);
    setMicrosoftCalendarEvents([]);
    setRecurringAnchors([]);
    setOneOffEvents([]);
    if (!uid) {
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    const unsubscribers = [];
    unsubscribers.push(onSnapshot(query(collection(db, 'google_calendar_events'), where('userId', '==', uid)), (snapshot) => {
      setGoogleCalendarEvents(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() }))
        .filter((event) => event.sourceType === 'google_calendar'));
    }));
    unsubscribers.push(onSnapshot(query(collection(db, 'microsoft_calendar_events'), where('userId', '==', uid)), (snapshot) => {
      setMicrosoftCalendarEvents(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() }))
        .filter((event) => event.sourceType === 'microsoft_calendar' || event.sourceType === 'outlook'));
    }));
    unsubscribers.push(onSnapshot(query(collection(db, 'recurring_anchors'), where('userId', '==', uid)), (snapshot) => {
      setRecurringAnchors(snapshot.docs.map((docRef) => normalizeAnchor({ id: docRef.id, ...docRef.data() })));
    }));
    unsubscribers.push(onSnapshot(query(collection(db, 'one_off_events'), where('userId', '==', uid)), (snapshot) => {
      setOneOffEvents(snapshot.docs.map((docRef) => ({ id: docRef.id, ...docRef.data() })));
    }));
    const planDate = localDateKey;
    unsubscribers.push(onSnapshot(doc(db, 'daily_plans', `${uid}_${planDate}`), (snapshot) => {
      setPlan(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null);
      setLoading(false);
    }));
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [currentUser?.uid, localDateKey]);

  const commitmentEvents = useMemo(() => buildDayCommitmentEvents({
    targetDate: new Date(`${localDateKey}T12:00:00`),
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
    microsoftCalendarEvents,
  }), [recurringAnchors, oneOffEvents, googleCalendarEvents, microsoftCalendarEvents, localDateKey]);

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
        targetDate: new Date(`${localDateKey}T12:00:00`),
      });
      const planDate = localDateKey;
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
    planMessage,
    timetableWithCalendar,
    executionTimeline: null,
    scheduleExplainability,
    scheduleDiagnostics,
    scheduleWarnings,
    blockedTasks,
    unscheduledTasks,
    weeklyPlan,
    planDate: localDateKey,
    forecast,
    nextBestTask,
    currentTask,
    nextTask,
    blockAwareness,
    currentEnergy,
    planDay,
    startFromBlock,
    resolveTaskExecution,
    tasks,
    projects,
  };
};
