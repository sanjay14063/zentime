/**
 * Unified cross-page execution actions.
 *
 * @module hooks/useExecutionActions
 */

import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { useAppState } from '../state/appState';
import { useExecution } from '../contexts/ExecutionContext';
import { completeTask, skipTask, startTask } from '../services/executionEngine';
import { buildTaskBehaviorUpdate } from '../services/taskBehaviorEngine';
import { buildTaskCompletionMetadata } from '../services/taskExecutionMetadata';
import { TASK_STATUS } from '../services/normalization';
import { usePomodoro } from '../contexts/PomodoroContext';
import { trackTaskCompleted } from '../services/analytics';

/**
 * @returns {{
 *   startTaskFromBlock: (block: Object) => Promise<Object|null>,
 *   startTaskById: (taskId: string) => Promise<Object|null>,
 *   completeActiveTask: (task: Object, options?: { completed?: boolean }) => Promise<void>,
 *   skipActiveTask: (task: Object) => Promise<void>,
 *   pauseSession: () => void,
 *   resumeSession: () => void,
 *   startPomodoroForTask: (task: Object) => Promise<Object|null>,
 * }}
 */
export function useExecutionActions() {
  const navigate = useNavigate();
  const { state, dispatch } = useAppState();
  const { tasks, getTaskById } = useExecution();
  const { pauseTimer, startTimer, isRunning, currentSessionType, skipSession } = usePomodoro();

  const setWorking = useCallback((task, block = null) => {
    const engineState = startTask(task.id);
    dispatch({
      type: 'SET_EXECUTION_STATE',
      payload: {
        ...engineState,
        activeTask: { id: task.id, title: task.title },
      },
    });
    dispatch({
      type: 'SET_SESSION',
      payload: {
        phase: 'working',
        activeTaskId: task.id,
        activeBlockId: block?.id ?? block?.blockId ?? null,
      },
    });
    dispatch({ type: 'SET_ACTIVE_TASK', payload: task });
    dispatch({ type: 'SET_ACTION_CUE', payload: { type: 'current', label: task.title } });
  }, [dispatch]);

  const startTaskById = useCallback(async (taskId) => {
    const task = getTaskById(taskId) ?? tasks.find((item) => item.id === taskId);
    if (!task) return null;

    setWorking(task);
    try {
      await updateDoc(doc(db, 'tasks', task.id), buildTaskBehaviorUpdate(task, 'start'));
    } catch (error) {
      console.error('Error recording task start:', error);
    }
    return task;
  }, [getTaskById, tasks, setWorking]);

  const startTaskFromBlock = useCallback(async (block) => {
    if (!block?.taskId) return null;
    return startTaskById(block.taskId);
  }, [startTaskById]);

  const startFocusSession = useCallback(async (task, block = null) => {
    if (!task?.id) return null;
    await startTaskById(task.id);
    dispatch({
      type: 'SET_FOCUS_REQUEST',
      payload: {
        taskId: task.id,
        blockId: block?.id ?? null,
      },
    });
    dispatch({
      type: 'SET_SESSION',
      payload: {
        phase: 'working',
        focusOverlayOpen: true,
        activeTaskId: task.id,
        activeBlockId: block?.id ?? null,
      },
    });
    return task;
  }, [dispatch, startTaskById]);

  const startPomodoroForTask = useCallback(async (task) => {
    if (!task?.id) return null;
    setWorking(task);
    if (!isRunning || currentSessionType !== 'focus') {
      startTimer({
        associatedTaskId: task.id,
        associatedProjectId: task.projectId || null,
      });
    }
    try {
      await updateDoc(doc(db, 'tasks', task.id), buildTaskBehaviorUpdate(task, 'start'));
    } catch (error) {
      console.error('Error recording pomodoro task start:', error);
    }
    return task;
  }, [setWorking, isRunning, currentSessionType, startTimer]);

  const startPomodoroForTaskAndOpen = useCallback(async (task, block = null) => {
    const started = await startPomodoroForTask(task);
    if (!started) return null;
    dispatch({
      type: 'SET_SESSION',
      payload: {
        activeBlockId: block?.id ?? null,
      },
    });
    navigate('/pomodoro');
    return started;
  }, [startPomodoroForTask, dispatch, navigate]);

  const closeFocusSession = useCallback(() => {
    dispatch({ type: 'SET_FOCUS_REQUEST', payload: null });
    dispatch({
      type: 'SET_SESSION',
      payload: { focusOverlayOpen: false },
    });
  }, [dispatch]);

  const startBreakSession = useCallback(() => {
    dispatch({
      type: 'SET_SESSION',
      payload: { phase: 'break', focusOverlayOpen: false },
    });
    if (currentSessionType === 'focus') {
      skipSession();
    }
    startTimer();
  }, [dispatch, currentSessionType, skipSession, startTimer]);

  const completeActiveTask = useCallback(async (task, options = {}) => {
    if (!task?.id) return;
    const completed = options.completed !== false;
    const engineState = completed ? completeTask(task.id) : skipTask(task.id);

    dispatch({ type: 'SET_EXECUTION_STATE', payload: engineState });
    dispatch({
      type: 'SET_SESSION',
      payload: {
        phase: completed ? 'completed' : 'idle',
        activeTaskId: completed ? null : state.session.activeTaskId,
        activeBlockId: completed ? null : state.session.activeBlockId,
      },
    });

    if (completed) {
      dispatch({ type: 'SET_ACTIVE_TASK', payload: null });
    }

    if (completed && !task.completed) {
      trackTaskCompleted();
    }

    await updateDoc(doc(db, 'tasks', task.id), {
      ...buildTaskBehaviorUpdate(task, completed ? 'complete' : 'delay', completed ? {} : { delayMinutes: 15 }),
      ...buildTaskCompletionMetadata(task, { completed }),
      status: completed ? TASK_STATUS.COMPLETED : TASK_STATUS.PENDING,
    });
  }, [dispatch, state.session.activeBlockId, state.session.activeTaskId]);

  const skipActiveTask = useCallback(async (task) => {
    if (!task?.id) return;
    const engineState = skipTask(task.id);
    dispatch({ type: 'SET_EXECUTION_STATE', payload: engineState });
    dispatch({
      type: 'SET_SESSION',
      payload: { phase: 'idle', activeTaskId: null, activeBlockId: null },
    });
    dispatch({ type: 'SET_ACTIVE_TASK', payload: null });

    await updateDoc(doc(db, 'tasks', task.id), {
      ...buildTaskBehaviorUpdate(task, 'skip'),
      status: TASK_STATUS.SKIPPED,
      updatedAt: new Date().toISOString(),
    });
  }, [dispatch]);

  const pauseSession = useCallback(() => {
    pauseTimer();
    dispatch({ type: 'SET_SESSION', payload: { phase: 'paused' } });
  }, [dispatch, pauseTimer]);

  const resumeSession = useCallback(() => {
    startTimer();
    dispatch({
      type: 'SET_SESSION',
      payload: { phase: currentSessionType === 'focus' ? 'working' : 'break' },
    });
  }, [dispatch, startTimer, currentSessionType]);

  return {
    startTaskFromBlock,
    startTaskById,
    startFocusSession,
    startPomodoroForTask,
    startPomodoroForTaskAndOpen,
    closeFocusSession,
    startBreakSession,
    completeActiveTask,
    skipActiveTask,
    pauseSession,
    resumeSession,
  };
}
