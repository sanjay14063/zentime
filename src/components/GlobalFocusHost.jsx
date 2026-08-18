import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import FocusMode from './FocusMode';
import { useAppState } from '../state/appState';
import { useExecution } from '../contexts/ExecutionContext';
import { useExecutionActions } from '../hooks/useExecutionActions';

/**
 * Global focus session host — one overlay from any page/reminder.
 */
export default function GlobalFocusHost() {
  const navigate = useNavigate();
  const { state } = useAppState();
  const { getTaskById, currentEnergy, nextTask, blockAwareness } = useExecution();
  const {
    closeFocusSession,
    completeActiveTask,
    startFocusSession,
    startBreakSession,
  } = useExecutionActions();

  const task = useMemo(() => {
    const taskId = state.focusRequest?.taskId;
    if (!taskId) return null;
    return getTaskById(taskId);
  }, [state.focusRequest, getTaskById]);

  if (!state.focusRequest || !task) return null;

  const continueTask = blockAwareness?.nextBlock?.taskId
    ? getTaskById(blockAwareness.nextBlock.taskId)
    : nextTask;

  return (
    <FocusMode
      task={task}
      currentEnergy={currentEnergy}
      nextTask={continueTask ? { id: continueTask.id, title: continueTask.title } : null}
      onExit={() => closeFocusSession()}
      onComplete={async (completedTask, options = {}) => {
        const outcome = options.outcome ?? completedTask.sessionOutcome;

        if (outcome === 'complete') {
          await completeActiveTask(completedTask, { completed: true });
          closeFocusSession();
          return;
        }

        if (outcome === 'continue') {
          closeFocusSession();
          if (continueTask && continueTask.id !== completedTask.id) {
            await startFocusSession(continueTask, blockAwareness.nextBlock);
          }
          return;
        }

        if (outcome === 'break') {
          closeFocusSession();
          startBreakSession();
          navigate('/pomodoro');
          return;
        }

        if (outcome === 'later') {
          await completeActiveTask(completedTask, { completed: false });
          closeFocusSession();
          return;
        }

        await completeActiveTask(completedTask, {
          completed: completedTask.sessionOutcome !== 'partial',
        });
        closeFocusSession();

        if (options.continueNext && continueTask && continueTask.id !== completedTask.id) {
          await startFocusSession(continueTask, blockAwareness.nextBlock);
        }
      }}
    />
  );
}
