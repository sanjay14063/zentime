/**
 * Timetable View
 * 
 * Time-based calendar system (not a task list)
 * Week view with time grid (06:00-23:00)
 * Click/drag to create blocks
 * Drag/resize existing blocks
 */

import React, { useMemo, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { startOfWeek, addWeeks, subWeeks, format } from 'date-fns';
import { HiCalendar, HiChevronLeft, HiChevronRight, HiLink, HiPencil } from 'react-icons/hi';
import { TimetableProvider, useTimetable } from '../contexts/TimetableContext';
import CalendarGrid from '../components/CalendarGrid';
import TimetableBlockModal from '../components/TimetableBlockModal';
import TimetableConflictModal from '../components/TimetableConflictModal';
import CommitmentManager from '../components/CommitmentManager';
import ScheduleDebugPanel from '../components/ScheduleDebugPanel';
import TaskBlockActionModal from '../components/TaskBlockActionModal';
import TaskDetailPanel from '../components/TaskDetailPanel';
import TaskForm from '../components/TaskForm';
import FocusMode from '../components/FocusMode';
import ExecutionIntensityChip from '../components/ExecutionIntensityChip';
import { useExecution } from '../contexts/ExecutionContext';
import { useExecutionActions } from '../hooks/useExecutionActions';
import { useToast } from '../contexts/ToastContext';
import { useDialog } from '../contexts/DialogContext';
import { isUserFacingConstraintWarning, uniqueScheduleWarnings } from '../execution/scheduling/conflictPolicy';
import RecoveryBlockDialog from '../components/RecoveryBlockDialog';
import { auth, db } from '../firebase/config';
import { doc, updateDoc } from 'firebase/firestore';
import { serializeTaskForDb } from '../services/normalization';
import {
  analyzeTimetableConflicts,
  dateKeyForWeekDay,
  enrichConflictAnalysis,
  findAlternativeSlot,
} from '../services/timetableConflicts';
import './TimetableView.css';

const TimetableViewContent = () => {
  const {
    blocks,
    recurringAnchors,
    weekStart,
    setWeekStart,
    weekBlocks,
    scheduleExplainability,
    weeklyPlan,
    executionWindowsByDay,
    schedulingPreferences,
    setSchedulingPreferences,
    tasks,
    projects,
    loading,
    editingBlock,
    setEditingBlock,
    createBlock,
    updateBlock,
    deleteBlock,
    moveBlock,
    resizeBlock,
    skipAnchorOccurrence,
    skipBlockOccurrence,
    moveAnchorOccurrence,
    moveBlockOccurrence,
  } = useTimetable();

  const navigate = useNavigate();
  const { show: showToast } = useToast();
  const { confirm } = useDialog();
  const { getTaskById, currentEnergy } = useExecution();
  const {
    startTaskFromBlock,
    startPomodoroForTask,
    completeActiveTask,
    skipActiveTask,
  } = useExecutionActions();

  const [showCommitmentManager, setShowCommitmentManager] = useState(false);
  const [selectedTaskBlock, setSelectedTaskBlock] = useState(null);
  const [editingTask, setEditingTask] = useState(null);
  const [focusTask, setFocusTask] = useState(null);
  const [showFocusMode, setShowFocusMode] = useState(false);
  const [recoveryDetail, setRecoveryDetail] = useState(null);
  const [pendingBlockData, setPendingBlockData] = useState(null);
  const [conflictAnalysis, setConflictAnalysis] = useState(null);
  const [pendingMove, setPendingMove] = useState(null);
  const [resolvedConflictIds, setResolvedConflictIds] = useState([]);
  const [taskRescheduleRequested, setTaskRescheduleRequested] = useState(false);

  const selectedTask = useMemo(
    () => (selectedTaskBlock?.taskId ? getTaskById(selectedTaskBlock.taskId) : null),
    [selectedTaskBlock, getTaskById]
  );

  const updateTaskFields = async (taskId, fields) => {
    if (!auth.currentUser) return;
    await updateDoc(doc(db, 'tasks', taskId), {
      ...fields,
      updatedAt: new Date().toISOString(),
    });
  };

  const tasksById = useMemo(() => {
    const map = new Map();
    (tasks ?? []).forEach((task) => map.set(task.id, task));
    return map;
  }, [tasks]);

  // Handle cell click (create new block)
  const handleCellClick = (day, minutes) => {
    const newBlock = {
      name: '',
      startMinutes: minutes,
      endMinutes: minutes + 60, // Default 1 hour
      day,
      category: 'other',
    };
    setEditingBlock(newBlock);
  };

  // Handle cell drag (create block with duration)
  const handleCellDrag = (day, startMinutes, endMinutes) => {
    const newBlock = {
      name: '',
      startMinutes,
      endMinutes,
      day,
      category: 'other',
    };
    setEditingBlock(newBlock);
  };

  // Handle block click (edit)
  const handleBlockClick = (block) => {
    if (block.sourceType === 'task' || (block.type === 'scheduled' && block.taskId)) {
      setSelectedTaskBlock(block);
      return;
    }
    if (block.type === 'recovery' || block.sourceType === 'recovery' || block.sourceType === 'lunch') {
      setRecoveryDetail(block);
      return;
    }
    if (block.readOnly) {
      setShowCommitmentManager(true);
      return;
    }
    // If it's an occurrence, find the parent block
    if (block.isOccurrence && block.parentBlockId) {
      const parentBlock = blocks.find((b) => b.id === block.parentBlockId);
      if (parentBlock) {
        setEditingBlock({ ...parentBlock, day: block.day });
        return;
      }
    }
    if (block.parentBlockId) {
      const parentBlock = blocks.find((b) => b.id === block.parentBlockId);
      if (parentBlock) {
        setEditingBlock({ ...parentBlock, day: block.day, startMinutes: block.startMinutes, endMinutes: block.endMinutes });
        return;
      }
    }
    setEditingBlock(block);
  };

  const clearConflictState = useCallback(() => {
    setPendingBlockData(null);
    setConflictAnalysis(null);
    setPendingMove(null);
    setResolvedConflictIds([]);
    setTaskRescheduleRequested(false);
  }, []);

  const getRemainingConflicts = useCallback((analysis, resolvedIds) => {
    const resolved = new Set(resolvedIds);
    return (analysis?.conflicts ?? []).filter((c) => !resolved.has(c.id));
  }, []);

  const conflictContext = useMemo(() => ({
    weekBlocks,
    recurringAnchors,
    userBlocks: blocks,
    executionWindowsByDay,
    weekStart,
  }), [weekBlocks, recurringAnchors, blocks, executionWindowsByDay, weekStart]);

  const analyzeProposal = useCallback((proposal, excludeBlockId = null) => {
    const analysis = analyzeTimetableConflicts({
      day: proposal.day,
      startMinutes: proposal.startMinutes,
      endMinutes: proposal.endMinutes,
      weekBlocks,
      recurringAnchors,
      userBlocks: blocks,
      excludeBlockId,
    });
    return enrichConflictAnalysis(analysis, proposal, conflictContext);
  }, [weekBlocks, recurringAnchors, blocks, conflictContext]);

  const persistBlock = async (blockData, options = {}) => {
    const payload = options.protectedOverride
      ? { ...blockData, schedulingConflictStatus: 'intentional' }
      : blockData;

    if (editingBlock && editingBlock.id && !editingBlock.isOccurrence) {
      await updateBlock(editingBlock.id, payload);
    } else {
      await createBlock(payload);
    }
    setEditingBlock(null);
    clearConflictState();
  };

  const applyMove = async ({ blockId, newStartMinutes, newEndMinutes, day }) => {
    if (newEndMinutes != null) {
      await resizeBlock(blockId, newEndMinutes);
    }
    await moveBlock(blockId, newStartMinutes, day);
    clearConflictState();
  };

  const finalizeProposal = async (options = {}) => {
    if (pendingBlockData) {
      await persistBlock(pendingBlockData, options);
    } else if (pendingMove) {
      await applyMove(pendingMove);
    }
  };

  const tryFinalizeAfterResolution = async (options = {}) => {
    const finalizeOptions = {
      ...options,
      resolvedTasks: options.resolvedTasks ?? taskRescheduleRequested,
    };
    await finalizeProposal(finalizeOptions);
  };

  const advanceAfterConflictResolution = async (conflict, options = {}) => {
    const nextResolved = resolvedConflictIds.includes(conflict.id)
      ? resolvedConflictIds
      : [...resolvedConflictIds, conflict.id];
    const remaining = getRemainingConflicts(conflictAnalysis, nextResolved);

    if (remaining.length === 0) {
      await tryFinalizeAfterResolution(options);
      return;
    }

    setResolvedConflictIds(nextResolved);
  };

  const resolveSkipOccurrence = async (conflict, day) => {
    const dateKey = dateKeyForWeekDay(weekStart, day);
    if (conflict.anchorId) {
      await skipAnchorOccurrence(conflict.anchorId, dateKey);
      return;
    }

    const blockId = conflict.commitmentId?.replace(/--d\d+$/, '')
      ?? blocks.find((b) => b.id === conflict.id || `${b.id}_` === `${conflict.id}_`)?.id;
    if (blockId) {
      await skipBlockOccurrence(blockId, dateKey);
    }
  };

  const applyOccurrenceMove = async (conflict, day, slot) => {
    const dateKey = dateKeyForWeekDay(weekStart, day);
    if (conflict.anchorId) {
      await moveAnchorOccurrence(conflict.anchorId, dateKey, slot.startMinutes, slot.endMinutes);
      return true;
    }

    const blockId = conflict.commitmentId?.replace(/--d\d+$/, '')
      ?? blocks.find((b) => b.id === conflict.id || String(conflict.id).startsWith(`${b.id}_`))?.id;
    if (blockId) {
      await moveBlockOccurrence(blockId, dateKey, slot.startMinutes, slot.endMinutes);
      return true;
    }
    return false;
  };

  const resolveMoveOccurrence = async (conflict, day) => {
    const duration = conflict.endMinutes - conflict.startMinutes;
    const slot = findAlternativeSlot({
      day,
      duration,
      weekBlocks,
      executionWindowsByDay,
      weekStart,
      excludeIds: new Set([conflict.id, conflict.anchorId].filter(Boolean)),
    });

    if (!slot) {
      showToast('No alternative slot found. Try skipping instead.', { type: 'error', sound: false });
      return false;
    }

    return applyOccurrenceMove(conflict, day, slot);
  };

  const resolveShiftAfter = async (conflict, shiftSlot, day) => {
    if (!shiftSlot?.feasible) {
      showToast(`${conflict.title} can't fit immediately after this event.`, { type: 'error', sound: false });
      return false;
    }
    return applyOccurrenceMove(conflict, day, shiftSlot);
  };

  // Handle save (create or update)
  const handleSave = async (blockData) => {
    try {
      const analysis = analyzeProposal(
        blockData,
        editingBlock?.id && !editingBlock.isOccurrence ? editingBlock.id : null,
      );

      if (analysis.canCreateDirectly) {
        await persistBlock(blockData);
        return;
      }

      setPendingBlockData(blockData);
      setConflictAnalysis(analysis);
    } catch (error) {
      console.error('Error saving block:', error);
      showToast('Failed to save event. Please try again.', { type: 'error', sound: false });
    }
  };

  const handleConflictCancel = () => {
    clearConflictState();
  };

  const handleConflictChooseAnotherTime = () => {
    if (pendingBlockData) {
      setEditingBlock((current) => current ?? { ...pendingBlockData });
    }
    clearConflictState();
  };

  const handleConflictProtectedOverride = async () => {
    try {
      const conflict = conflictAnalysis?.conflicts?.find((c) => c.kind === 'protected');
      if (conflict) {
        await advanceAfterConflictResolution(conflict, { protectedOverride: true });
      } else {
        await tryFinalizeAfterResolution({ protectedOverride: true });
      }
    } catch (error) {
      console.error('Error saving event:', error);
      showToast('Failed to save event. Please try again.', { type: 'error', sound: false });
    }
  };

  const handleConflictRescheduleTasks = async (taskConflicts) => {
    try {
      const conflict = taskConflicts[0];
      if (!conflict) return;
      setTaskRescheduleRequested(true);
      const nextResolved = resolvedConflictIds.includes(conflict.id)
        ? resolvedConflictIds
        : [...resolvedConflictIds, conflict.id];
      const willFinalize = getRemainingConflicts(conflictAnalysis, nextResolved).length === 0;
      await advanceAfterConflictResolution(conflict, { resolvedTasks: true });
      if (willFinalize) {
        showToast('Event added. Affected tasks will be rescheduled.', { duration: 2200 });
      }
    } catch (error) {
      console.error('Error resolving conflict:', error);
      showToast('Failed to update timetable.', { type: 'error', sound: false });
    }
  };

  const handleConflictSkipOccurrence = async (conflict) => {
    try {
      const day = pendingBlockData?.day ?? pendingMove?.day;
      if (day == null) return;
      await resolveSkipOccurrence(conflict, day);
      await advanceAfterConflictResolution(conflict);
    } catch (error) {
      console.error('Error skipping occurrence:', error);
      showToast('Failed to skip occurrence.', { type: 'error', sound: false });
    }
  };

  const handleConflictShiftAfter = async (conflict, shiftSlot) => {
    try {
      const day = pendingBlockData?.day ?? pendingMove?.day;
      if (day == null) return;
      const shifted = await resolveShiftAfter(conflict, shiftSlot, day);
      if (!shifted) return;
      await advanceAfterConflictResolution(conflict);
    } catch (error) {
      console.error('Error shifting commitment:', error);
      showToast('Failed to move commitment.', { type: 'error', sound: false });
    }
  };

  const handleConflictReschedule = async (conflict) => {
    try {
      const day = pendingBlockData?.day ?? pendingMove?.day;
      if (day == null) return;
      const moved = await resolveMoveOccurrence(conflict, day);
      if (!moved) {
        showToast(`ZenTime couldn't find another suitable time for ${conflict.title}.`, { type: 'error', sound: false });
        return;
      }
      await advanceAfterConflictResolution(conflict);
    } catch (error) {
      console.error('Error rescheduling commitment:', error);
      showToast('Failed to reschedule commitment.', { type: 'error', sound: false });
    }
  };

  const handleConflictKeepExisting = () => {
    clearConflictState();
  };

  const checkMoveConflicts = async (block, newStartMinutes, newEndMinutes, day) => {
    const excludeBlockId = block.parentBlockId ?? block.id;
    const analysis = analyzeProposal({
      day,
      startMinutes: newStartMinutes,
      endMinutes: newEndMinutes ?? (newStartMinutes + (block.endMinutes - block.startMinutes)),
    }, excludeBlockId);

    if (analysis.canCreateDirectly) {
      await applyMove({
        blockId: excludeBlockId,
        newStartMinutes,
        newEndMinutes,
        day,
      });
      return;
    }

    setPendingMove({
      blockId: excludeBlockId,
      newStartMinutes,
      newEndMinutes: newEndMinutes ?? (newStartMinutes + (block.endMinutes - block.startMinutes)),
      day,
    });
    setConflictAnalysis(analysis);
  };

  // Handle block drag (move)
  const handleBlockDrag = async (block, newStartMinutes) => {
    if (block.readOnly || block.sourceType === 'task' || block.layer === 'generated') return;
    await checkMoveConflicts(block, newStartMinutes, null, block.day);
  };

  // Handle block resize
  const handleBlockResize = async (block, newStartTime, newEndTime) => {
    if (block.readOnly || block.sourceType === 'task' || block.layer === 'generated') return;
    await checkMoveConflicts(block, newStartTime, newEndTime, block.day);
  };

  // Handle delete
  const handleDelete = async () => {
    if (!editingBlock || !editingBlock.id || editingBlock.isOccurrence) return;

    const confirmed = await confirm({
      title: 'Delete block?',
      message: 'Are you sure you want to delete this block?',
      confirmLabel: 'Delete block',
    });
    if (!confirmed) return;

    try {
      await deleteBlock(editingBlock.id);
      setEditingBlock(null);
    } catch (error) {
      console.error('Error deleting block:', error);
      showToast('Failed to delete block. Please try again.', { type: 'error', sound: false });
    }
  };

  // Navigate weeks
  const handlePreviousWeek = () => {
    setWeekStart(subWeeks(weekStart, 1));
  };

  const handleNextWeek = () => {
    setWeekStart(addWeeks(weekStart, 1));
  };

  const handleToday = () => {
    setWeekStart(startOfWeek(new Date(), { weekStartsOn: 1 }));
  };

  if (loading) {
    return (
      <div style={{
        padding: 'var(--spacing-8)',
        textAlign: 'center',
        color: 'var(--text-color-light)',
      }}>
        Loading timetable...
      </div>
    );
  }

  return (
    <div className="timetable-shell">
    <div className="timetable-page page-shell">
      {/* Header — compact; grid is the hero */}
      <header className="page-header page-header--sticky">
        <div className="page-header__copy">
          <div className="timetable-page__title-row">
            <h1 className="page-header__title">
              <HiCalendar className="icon icon-md timetable-page__title-icon" aria-hidden="true" />
              Timetable
            </h1>
            <ExecutionIntensityChip />
          </div>
          <p className="page-header__subtitle">
            {format(weekStart, 'MMM d')} - {format(addWeeks(weekStart, 1), 'MMM d, yyyy')}
          </p>
        </div>

        <div className="page-header__actions">
          <button
            onClick={handlePreviousWeek}
            className="btn btn-secondary btn-icon"
            aria-label="Previous week"
          >
            <HiChevronLeft className="icon icon-lg" />
          </button>
          <button
            onClick={handleToday}
            className="btn btn-secondary"
          >
            Today
          </button>
          <button
            onClick={handleNextWeek}
            className="btn btn-secondary btn-icon"
            aria-label="Next week"
          >
            <HiChevronRight className="icon icon-lg" />
          </button>
        </div>
      </header>

      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--spacing-3)',
        marginBottom: 'var(--spacing-4)',
      }}>
        {weeklyPlan?.warnings?.some((w) => w.type === 'capacity' || isUserFacingConstraintWarning(w)) && (
          <div className="alert alert--warning">
            {uniqueScheduleWarnings(
              weeklyPlan.warnings.filter((w) => w.type === 'capacity' || isUserFacingConstraintWarning(w)),
            ).map((w) => (
              <p key={w.id || w.message} style={{ margin: 0 }}>{w.message}</p>
            ))}
          </div>
        )}
        <div className="timetable-page__toolbar">
          <div className="timetable-page__hint type-body-sm" data-coachmark="timetable-plan">
            Tap or drag on the timetable to add an event. Tap any block to edit or delete it.
          </div>
          <div className="timetable-page__tools">
            <button
              type="button"
              onClick={() => navigate('/connections')}
              className="btn btn-secondary btn-sm"
            >
              <HiLink className="icon icon-sm" />
              Connections
            </button>

            <button
              onClick={() => setShowCommitmentManager(true)}
              className="btn btn-secondary btn-sm"
              data-coachmark="timetable-commitments"
            >
              <HiPencil className="icon icon-sm" />
              Edit Commitments
            </button>

            <label
              className="type-body-sm"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={schedulingPreferences.showFullDay}
                onChange={(e) => setSchedulingPreferences({ showFullDay: e.target.checked })}
              />
              Show full day
            </label>
          </div>
        </div>
      </div>

      {/* Calendar Grid */}
      <div
        className="timetable-page__grid-wrap"
        style={{
          flex: 1,
          height: 'calc(100vh - 240px)',
          minHeight: '480px',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <CalendarGrid
          weekStart={weekStart}
          onCellClick={handleCellClick}
          onCellDrag={handleCellDrag}
          blocksByDay={weekBlocks}
          onBlockClick={handleBlockClick}
          onBlockDrag={handleBlockDrag}
          onBlockResize={handleBlockResize}
          showFullDay={schedulingPreferences.showFullDay}
          executionWindowsByDay={executionWindowsByDay}
          projects={projects}
          tasksById={tasksById}
        />
      </div>

      {recoveryDetail && (
        <RecoveryBlockDialog
          block={recoveryDetail}
          onClose={() => setRecoveryDetail(null)}
        />
      )}

      {/* Edit Modal */}
      {editingBlock && (
        <TimetableBlockModal
          block={editingBlock}
          onSave={handleSave}
          onCancel={() => {
            setEditingBlock(null);
            clearConflictState();
          }}
          onDelete={handleDelete}
        />
      )}

      {conflictAnalysis && !conflictAnalysis.canCreateDirectly && (
        <TimetableConflictModal
          analysis={conflictAnalysis}
          resolvedConflictIds={resolvedConflictIds}
          onCancel={handleConflictCancel}
          onScheduleProtectedOverride={handleConflictProtectedOverride}
          onRescheduleTasks={handleConflictRescheduleTasks}
          onSkipOccurrence={handleConflictSkipOccurrence}
          onShiftAfter={handleConflictShiftAfter}
          onReschedule={handleConflictReschedule}
          onKeepExisting={handleConflictKeepExisting}
          onChooseAnotherTime={handleConflictChooseAnotherTime}
        />
      )}

      {showCommitmentManager && (
        <CommitmentManager onClose={() => setShowCommitmentManager(false)} />
      )}

      {selectedTask && !editingTask && (
        <TaskDetailPanel
          variant="modal"
          task={selectedTask}
          projects={projects}
          onClose={() => setSelectedTaskBlock(null)}
          onUpdateFields={updateTaskFields}
          onToggleComplete={async () => {
            await completeActiveTask(selectedTask);
            showToast('Task completed', { sound: true, duration: 2200 });
          }}
          onStartFocus={async () => {
            const task = await startTaskFromBlock(selectedTaskBlock);
            if (!task) return;
            setFocusTask(task);
            setShowFocusMode(true);
            setSelectedTaskBlock(null);
            showToast(`Focus started: ${task.title}`, { soundEvent: 'timer_start', duration: 1800 });
          }}
          onStartPomodoro={async () => {
            const task = await startPomodoroForTask(selectedTask || { id: selectedTaskBlock.taskId, title: selectedTaskBlock.name });
            if (!task) return;
            setSelectedTaskBlock(null);
            navigate('/pomodoro');
          }}
          onSkip={async () => {
            await skipActiveTask(selectedTask);
            setSelectedTaskBlock(null);
            showToast('Task skipped', { duration: 1800 });
          }}
          onEditTask={(current) => setEditingTask(current)}
        />
      )}

      {selectedTaskBlock && !selectedTask && (
        <TaskBlockActionModal
          block={selectedTaskBlock}
          task={selectedTask}
          onClose={() => setSelectedTaskBlock(null)}
          onStartFocus={async () => {
            const task = await startTaskFromBlock(selectedTaskBlock);
            if (!task) return;
            setFocusTask(task);
            setShowFocusMode(true);
            setSelectedTaskBlock(null);
            showToast(`Focus started: ${task.title}`, { soundEvent: 'timer_start', duration: 1800 });
          }}
          onStartPomodoro={async () => {
            const task = await startPomodoroForTask(selectedTask || { id: selectedTaskBlock.taskId, title: selectedTaskBlock.name });
            if (!task) return;
            setSelectedTaskBlock(null);
            navigate('/pomodoro');
          }}
          onViewDetails={() => {
            setSelectedTaskBlock(null);
            navigate('/tasks');
          }}
          onComplete={async () => {
            if (!selectedTask) return;
            await completeActiveTask(selectedTask);
            setSelectedTaskBlock(null);
            showToast('Task completed', { sound: true, duration: 2200 });
          }}
          onSkip={async () => {
            if (!selectedTask) return;
            await skipActiveTask(selectedTask);
            setSelectedTaskBlock(null);
            showToast('Task skipped', { duration: 1800 });
          }}
          onReschedule={() => {
            setSelectedTaskBlock(null);
            navigate('/plan');
          }}
        />
      )}

      {editingTask && (
        <TaskForm
          task={editingTask}
          onSave={async (data) => {
            if (!auth.currentUser) return;
            await updateDoc(
              doc(db, 'tasks', editingTask.id),
              serializeTaskForDb({ ...editingTask, ...data, id: editingTask.id }, auth.currentUser.uid),
            );
            setEditingTask(null);
          }}
          onCancel={() => setEditingTask(null)}
          projects={projects}
        />
      )}

      {showFocusMode && focusTask && (
        <FocusMode
          task={focusTask}
          currentEnergy={currentEnergy}
          onExit={() => {
            setShowFocusMode(false);
            setFocusTask(null);
          }}
          onComplete={async (task) => {
            await completeActiveTask(task, { completed: task.sessionOutcome !== 'partial' });
            setShowFocusMode(false);
            setFocusTask(null);
            showToast('Session complete', { sound: true, duration: 2200 });
          }}
        />
      )}

      <ScheduleDebugPanel explainability={scheduleExplainability} tasks={tasks} />
    </div>
    </div>
  );
};

// Wrapper with Provider
const TimetableView = () => {
  return (
    <TimetableProvider>
      <TimetableViewContent />
    </TimetableProvider>
  );
};

export default TimetableView;
