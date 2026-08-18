/**
 * Timetable View
 * 
 * Time-based calendar system (not a task list)
 * Week view with time grid (06:00-23:00)
 * Click/drag to create blocks
 * Drag/resize existing blocks
 */

import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { startOfWeek, addWeeks, subWeeks, format, formatDistanceToNow } from 'date-fns';
import { HiCalendar, HiChevronLeft, HiChevronRight, HiLink, HiRefresh, HiXCircle, HiPencil } from 'react-icons/hi';
import { TimetableProvider, useTimetable } from '../contexts/TimetableContext';
import CalendarGrid from '../components/CalendarGrid';
import TimetableBlockModal from '../components/TimetableBlockModal';
import CommitmentManager from '../components/CommitmentManager';
import ScheduleDebugPanel from '../components/ScheduleDebugPanel';
import TaskBlockActionModal from '../components/TaskBlockActionModal';
import FocusMode from '../components/FocusMode';
import { connectAndSyncGoogleCalendar, disconnectGoogleCalendar, refreshGoogleCalendar } from '../services/googleCalendar';
import { useExecution } from '../contexts/ExecutionContext';
import { useExecutionActions } from '../hooks/useExecutionActions';
import { useToast } from '../contexts/ToastContext';
import ExecutionIntensityChip from '../components/ExecutionIntensityChip';

const TimetableViewContent = () => {
  const {
    currentUser,
    weekStart,
    setWeekStart,
    weekBlocks,
    scheduleExplainability,
    executionWindowsByDay,
    schedulingPreferences,
    setSchedulingPreferences,
    tasks,
    loading,
    editingBlock,
    setEditingBlock,
    calendarConnection,
    createBlock,
    updateBlock,
    deleteBlock,
    moveBlock,
    resizeBlock,
  } = useTimetable();

  const navigate = useNavigate();
  const { show: showToast } = useToast();
  const { getTaskById, currentEnergy } = useExecution();
  const {
    startTaskFromBlock,
    startPomodoroForTask,
    completeActiveTask,
    skipActiveTask,
  } = useExecutionActions();

  const [calendarActionLoading, setCalendarActionLoading] = useState(false);
  const [calendarMessage, setCalendarMessage] = useState(null);
  const [showCommitmentManager, setShowCommitmentManager] = useState(false);
  const [selectedTaskBlock, setSelectedTaskBlock] = useState(null);
  const [focusTask, setFocusTask] = useState(null);
  const [showFocusMode, setShowFocusMode] = useState(false);

  const selectedTask = useMemo(
    () => (selectedTaskBlock?.taskId ? getTaskById(selectedTaskBlock.taskId) : null),
    [selectedTaskBlock, getTaskById]
  );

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
    if (block.type === 'recovery') {
      return;
    }
    if (block.readOnly) {
      setShowCommitmentManager(true);
      return;
    }
    // If it's an occurrence, find the parent block
    if (block.isOccurrence && block.parentBlockId) {
      // Find parent block from all blocks
      const parentBlock = weekBlocks[Object.keys(weekBlocks)[0]]?.find(
        b => b.id === block.parentBlockId
      );
      if (parentBlock) {
        setEditingBlock(parentBlock);
        return;
      }
    }
    setEditingBlock(block);
  };

  // Handle block drag (move)
  const handleBlockDrag = async (block, newStartMinutes) => {
    const day = block.day;
    await moveBlock(block.id, newStartMinutes, day);
  };

  // Handle block resize
  const handleBlockResize = async (block, newStartTime, newEndTime) => {
    await resizeBlock(block.id, newEndTime);
    if (newStartTime !== block.startMinutes) {
      await moveBlock(block.id, newStartTime, block.day);
    }
  };

  // Handle save (create or update)
  const handleSave = async (blockData) => {
    try {
      if (editingBlock && editingBlock.id && !editingBlock.isOccurrence) {
        // Update existing block
        await updateBlock(editingBlock.id, blockData);
      } else {
        // Create new block
        await createBlock(blockData);
      }
      setEditingBlock(null);
    } catch (error) {
      console.error('Error saving block:', error);
      alert('Failed to save block. Please try again.');
    }
  };

  // Handle delete
  const handleDelete = async () => {
    if (!editingBlock || !editingBlock.id || editingBlock.isOccurrence) return;
    
    if (window.confirm('Are you sure you want to delete this block?')) {
      try {
        await deleteBlock(editingBlock.id);
        setEditingBlock(null);
      } catch (error) {
        console.error('Error deleting block:', error);
        alert('Failed to delete block. Please try again.');
      }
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

  const handleConnectCalendar = async () => {
    if (!currentUser) return;

    setCalendarActionLoading(true);
    setCalendarMessage(null);
    try {
      const result = await connectAndSyncGoogleCalendar(currentUser);
      setCalendarMessage({
        type: 'success',
        text: `Calendar connected. Imported ${result.importedCount} timed events.`,
      });
    } catch (error) {
      console.error('Error syncing Google Calendar:', error);
      setCalendarMessage({
        type: 'error',
        text: error.message || 'Could not connect Google Calendar.',
      });
    } finally {
      setCalendarActionLoading(false);
    }
  };

  const handleRefreshCalendar = async () => {
    if (!currentUser) return;

    setCalendarActionLoading(true);
    setCalendarMessage({ type: 'info', text: 'Syncing calendar...' });
    try {
      const result = await refreshGoogleCalendar(currentUser);
      setCalendarMessage({
        type: 'success',
        text: `Calendar updated. ${result.importedCount} timed events synced.`,
      });
    } catch (error) {
      console.error('Error refreshing Google Calendar:', error);
      setCalendarMessage({
        type: 'error',
        text: error.message || 'Could not refresh Google Calendar.',
      });
    } finally {
      setCalendarActionLoading(false);
    }
  };

  const handleDisconnectCalendar = async () => {
    if (!currentUser) return;

    setCalendarActionLoading(true);
    setCalendarMessage(null);
    try {
      await disconnectGoogleCalendar(currentUser.uid);
      setCalendarMessage({
        type: 'success',
        text: 'Google Calendar disconnected and imported events removed.',
      });
    } catch (error) {
      console.error('Error disconnecting Google Calendar:', error);
      setCalendarMessage({
        type: 'error',
        text: error.message || 'Could not disconnect Google Calendar.',
      });
    } finally {
      setCalendarActionLoading(false);
    }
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

  const lastSyncedLabel = calendarConnection?.lastSyncedAt
    ? `Last synced ${formatDistanceToNow(new Date(calendarConnection.lastSyncedAt), { addSuffix: true })}`
    : null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: 'min-content',
        width: '100%',
        maxWidth: 'var(--container-xl)',
        margin: '0 auto',
        padding: 'var(--spacing-5) var(--spacing-6)',
        backgroundColor: 'var(--bg-color)',
      }}
    >
      {/* Header — compact; grid is the hero */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 'var(--spacing-3)',
        paddingBottom: 'var(--spacing-2)',
        borderBottom: '1px solid var(--border-color)',
        flexShrink: 0,
        gap: 'var(--spacing-3)',
        flexWrap: 'wrap',
      }}>
        <div>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--spacing-3)',
            flexWrap: 'wrap',
          }}>
            <h1 className="type-section-title" style={{
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
            }}>
              <HiCalendar className="icon icon-md" style={{ color: 'var(--primary-color)' }} />
              Timetable
            </h1>
            <ExecutionIntensityChip />
          </div>
          <p className="type-caption" style={{ margin: 'var(--spacing-1) 0 0' }}>
            {format(weekStart, 'MMM d')} - {format(addWeeks(weekStart, 1), 'MMM d, yyyy')}
          </p>
        </div>

        {/* Navigation */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--spacing-2)',
        }}>
          <button
            onClick={handlePreviousWeek}
            className="btn btn-secondary btn-icon"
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
          >
            <HiChevronRight className="icon icon-lg" />
          </button>
        </div>
      </div>

      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--spacing-3)',
        marginBottom: 'var(--spacing-4)',
      }}>
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: 'var(--spacing-3)',
          alignItems: 'center',
        }}>
          <div className="type-body-sm">
            Click or drag on the timetable to add a block. Tap any block to edit or delete it.
          </div>
          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--spacing-2)',
          }}>
            {calendarConnection?.status === 'connected' ? (
              <button
                onClick={handleRefreshCalendar}
                disabled={calendarActionLoading}
                className="btn btn-secondary btn-sm"
              >
                <HiRefresh className="icon icon-sm" />
                {calendarActionLoading ? 'Syncing...' : 'Refresh Calendar'}
              </button>
            ) : (
              <button
                onClick={handleConnectCalendar}
                disabled={calendarActionLoading}
                className="btn btn-secondary btn-sm"
              >
                <HiLink className="icon icon-sm" />
                {calendarActionLoading ? 'Connecting...' : 'Connect Google Calendar'}
              </button>
            )}

            {calendarConnection?.status === 'connected' && (
              <button
                onClick={handleDisconnectCalendar}
              disabled={calendarActionLoading}
              className="btn btn-secondary btn-sm"
              style={{ color: 'var(--text-color-light)' }}
            >
                <HiXCircle className="icon icon-sm" />
                Disconnect
              </button>
            )}

            <button
              onClick={() => setShowCommitmentManager(true)}
              className="btn btn-secondary btn-sm"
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

        {calendarMessage && (
          <div className="alert alert--info type-body-sm" style={{
            padding: 'var(--spacing-2) var(--spacing-3)',
            borderRadius: 'var(--radius-md)',
            color: calendarMessage.type === 'success' ? '#166534' : calendarMessage.type === 'info' ? 'var(--primary-color)' : '#b91c1c',
            backgroundColor: calendarMessage.type === 'success' ? 'rgba(52, 168, 83, 0.1)' : calendarMessage.type === 'info' ? 'rgba(35, 131, 226, 0.1)' : 'rgba(239, 68, 68, 0.12)',
            border: `1px solid ${calendarMessage.type === 'success' ? 'rgba(52, 168, 83, 0.2)' : calendarMessage.type === 'info' ? 'rgba(35, 131, 226, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
          }}>
            {calendarMessage.text}
          </div>
        )}
        {lastSyncedLabel && (
          <div className="type-caption">
            {lastSyncedLabel}
          </div>
        )}
      </div>

      {/* Calendar Grid */}
      <div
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
        />
      </div>

      {/* Edit Modal */}
      {editingBlock && (
        <TimetableBlockModal
          block={editingBlock}
          onSave={handleSave}
          onCancel={() => {
            setEditingBlock(null);
          }}
          onDelete={handleDelete}
        />
      )}

      {showCommitmentManager && (
        <CommitmentManager onClose={() => setShowCommitmentManager(false)} />
      )}

      {selectedTaskBlock && (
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
    </motion.div>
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
