import React, { forwardRef, useMemo, useState, useEffect, useRef, useCallback, useImperativeHandle } from 'react';
import {
  SortableContext,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { HiPlus } from 'react-icons/hi';
import TaskItem from './TaskItem';
import TaskForm from './TaskForm';
import TaskDetailPanel from './TaskDetailPanel';
import { parseNaturalLanguageTaskInput } from '../services/taskBehaviorEngine';
import { groupTasksByCompletedDay } from '../services/taskScope';
import { useToast } from '../contexts/ToastContext';
import { playSound, SOUND_EVENTS } from '../services/soundEngine';
import { usePersistedSplitWidth } from '../hooks/usePersistedSplitWidth';
import './TaskManager.css';

const TaskManager = forwardRef(({
  focusTasks,
  secondaryTasks,
  otherTasks,
  completedTasks = [],
  onAddTask,
  onUpdateTask,
  onDeleteTask,
  onRestoreTask,
  onToggleComplete,
  onStartFocusMode,
  onUpdateTaskFields,
  onReorderTasks,
  allPriorities = [],
  showPriorityExplanations = false,
  projects = new Map(),
  openTaskFormSignal = 0,
  defaultProjectId = '',
  onCreateProject,
  taskCatalog,
  listKind = 'open',
  hideCapture = false,
  emptyCopy,
  showProjectMeta,
}, ref) => {
  const { show: showToast } = useToast();
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [orderedIds, setOrderedIds] = useState([]);
  const [highlightedId, setHighlightedId] = useState(null);
  const [completingId, setCompletingId] = useState(null);
  const [completedExpanded, setCompletedExpanded] = useState(false);
  const [detailTask, setDetailTask] = useState(null);
  const highlightTimerRef = useRef(null);
  const completingTimerRef = useRef(null);
  const quickInputRef = useRef(null);
  const { width: editorWidth, beginResize: beginEditorResize } = usePersistedSplitWidth('tasksEditorWidth', {
    defaultValue: 360,
    min: 280,
    max: 520,
  });

  useEffect(() => {
    if (openTaskFormSignal > 0) setShowTaskForm(true);
  }, [openTaskFormSignal]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
      if (completingTimerRef.current) window.clearTimeout(completingTimerRef.current);
    },
    []
  );

  const allActiveTasks = useMemo(
    () => [...focusTasks, ...secondaryTasks, ...otherTasks],
    [focusTasks, secondaryTasks, otherTasks]
  );

  const taskIdsSig = useMemo(() => allActiveTasks.map((t) => t.id).join('|'), [allActiveTasks]);

  useEffect(() => {
    setOrderedIds(allActiveTasks.map((t) => t.id));
  }, [taskIdsSig, allActiveTasks]);

  const taskById = useMemo(() => {
    const map = new Map();
    allActiveTasks.forEach((t) => map.set(t.id, t));
    return map;
  }, [allActiveTasks]);

  const orderedTasks = useMemo(
    () => orderedIds.map((id) => taskById.get(id)).filter(Boolean),
    [orderedIds, taskById]
  );

  const priorityById = useMemo(() => {
    const map = new Map();
    allPriorities.forEach((p) => map.set(p.taskId, p));
    return map;
  }, [allPriorities]);

  const sortedCompleted = useMemo(
    () =>
      [...completedTasks].sort((a, b) => {
        const aTime = new Date(a.completedAt || 0).getTime();
        const bTime = new Date(b.completedAt || 0).getTime();
        return bTime - aTime;
      }),
    [completedTasks]
  );

  const completedByDay = useMemo(
    () => groupTasksByCompletedDay(listKind === 'completed' ? orderedTasks : sortedCompleted),
    [listKind, orderedTasks, sortedCompleted]
  );

  const detailTaskLive = useMemo(() => {
    if (!detailTask?.id) return null;
    const catalog = Array.isArray(taskCatalog) ? taskCatalog : [...allActiveTasks, ...completedTasks];
    return catalog.find((t) => t.id === detailTask.id) || [...allActiveTasks, ...completedTasks].find((t) => t.id === detailTask.id) || detailTask;
  }, [detailTask, allActiveTasks, completedTasks, taskCatalog]);

  const handleSortableDragEnd = useCallback(async (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = orderedIds.indexOf(active.id);
    const newIndex = orderedIds.indexOf(over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const nextIds = arrayMove(orderedIds, oldIndex, newIndex);
    setOrderedIds(nextIds);
    if (onReorderTasks) {
      await onReorderTasks(nextIds);
    }
  }, [orderedIds, onReorderTasks]);

  useImperativeHandle(ref, () => ({
    handleSortableDragEnd,
  }), [handleSortableDragEnd]);

  const revealCreatedTask = (taskId, title) => {
    if (!taskId) return;

    setHighlightedId(taskId);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => setHighlightedId(null), 2600);

    playSound(SOUND_EVENTS.SUCCESS, { volume: 0.3, theme: 'mild' });
    showToast(`Added “${title}”`, { sound: false });
  };

  const handleQuickAdd = async (e) => {
    e.preventDefault();
    const raw = quickTitle.trim();
    if (!raw) return;

    const parsed = parseNaturalLanguageTaskInput(raw);
    const title = parsed.title || raw;
    const taskId = await onAddTask({
      title,
      deadline: parsed.deadline,
      estimatedDuration: parsed.estimatedDuration,
      difficulty: parsed.difficulty,
      priority: parsed.priority ?? 3,
      tags: parsed.tags,
      projectId: defaultProjectId || null,
      rawInput: raw,
    });

    setQuickTitle('');
    revealCreatedTask(taskId, title);
    quickInputRef.current?.focus();
  };

  const handleToggleComplete = async (taskId) => {
    const task = [...allActiveTasks, ...completedTasks, ...(Array.isArray(taskCatalog) ? taskCatalog : [])].find((t) => t.id === taskId);
    const willComplete = task && !task.completed;

    if (willComplete) {
      setCompletingId(taskId);
      if (completingTimerRef.current) window.clearTimeout(completingTimerRef.current);
      completingTimerRef.current = window.setTimeout(() => setCompletingId(null), 450);
    }

    await onToggleComplete(taskId, { silent: willComplete });
  };

  const handleRenameTask = async (taskId, title) => {
    try {
      await onUpdateTaskFields(taskId, { title });
    } catch (error) {
      console.error('Error renaming task: ', error);
      showToast('Could not rename that task. Please try again.', { type: 'error', sound: false });
    }
  };

  const renderActiveTask = (task) => {
    const priorityInfo = priorityById.get(task.id);
    return (
      <TaskItem
        key={task.id}
        task={task}
        projects={projects}
        showProjectMeta={showProjectMeta ?? !defaultProjectId}
        onToggleComplete={handleToggleComplete}
        onEdit={() => setEditingTask(task)}
        onDelete={onDeleteTask}
        onRestore={listKind === 'deleted' ? onRestoreTask : undefined}
        onRename={handleRenameTask}
        onStartFocusMode={onStartFocusMode}
        onOpenDetail={setDetailTask}
        isSelected={detailTaskLive?.id === task.id}
        priorityInfo={priorityInfo}
        showPriorityExplanation={showPriorityExplanations}
        isBlocked={priorityInfo?.blocked || task.isBlocked}
        blockedByTitle={task.blockedByTitle}
        isHighlighted={highlightedId === task.id}
        isCompleting={completingId === task.id}
      />
    );
  };

  const renderCompletedTask = (task) => (
    <TaskItem
      key={task.id}
      task={task}
      projects={projects}
      showProjectMeta={showProjectMeta ?? !defaultProjectId}
      onToggleComplete={handleToggleComplete}
      onEdit={() => setEditingTask(task)}
      onDelete={onDeleteTask}
      onRestore={listKind === 'deleted' ? onRestoreTask : undefined}
      onOpenDetail={setDetailTask}
      isSelected={detailTaskLive?.id === task.id}
      showCompletedMeta
    />
  );

  const renderCompletedByDay = () => (
    <div className="task-completed-days">
      {completedByDay.map((group) => (
        <section key={group.key} className="task-completed-day" aria-labelledby={`completed-day-${group.key}`}>
          <h2 id={`completed-day-${group.key}`} className="task-completed-day__heading">
            <span className="task-completed-day__title">{group.label}</span>
            {group.detail && (
              <span className="task-completed-day__meta">{group.detail}</span>
            )}
            <span className="task-completed-day__rule" aria-hidden="true" />
          </h2>
          <div className="task-list">
            {group.tasks.map(renderCompletedTask)}
          </div>
        </section>
      ))}
    </div>
  );

  return (
    <div className="task-manager-shell">
    <div className="task-manager">
      {!hideCapture && (
      <form className="task-capture" onSubmit={handleQuickAdd} data-coachmark="tasks-capture">
        <input
          ref={quickInputRef}
          type="text"
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          placeholder="Capture a task…"
          aria-label="Add task"
          className="input input-task"
          autoFocus
        />
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setShowTaskForm(true)}
          title="Add with details"
        >
          <HiPlus className="icon icon-sm" />
          Details
        </button>
      </form>
      )}

      {orderedTasks.length === 0 && sortedCompleted.length === 0 ? (
        <div className="task-list__empty">
          {emptyCopy || 'Nothing here yet. Type above and press Enter to capture your first task.'}
        </div>
      ) : (
        <div className="task-manager__scroll">
          {orderedTasks.length === 0 ? (
            <div className="task-list__empty">
              {emptyCopy || 'No open tasks in this view.'}
            </div>
          ) : listKind === 'open' ? (
            <SortableContext items={orderedIds} strategy={verticalListSortingStrategy}>
              <div className="task-list">
                {orderedTasks.map(renderActiveTask)}
              </div>
            </SortableContext>
          ) : listKind === 'completed' ? (
            renderCompletedByDay()
          ) : (
            <div className="task-list">
              {orderedTasks.map(renderActiveTask)}
            </div>
          )}

          {listKind === 'open' && sortedCompleted.length > 0 && (
            <section className="task-completed-section">
              <button
                type="button"
                className="task-completed-section__toggle"
                onClick={() => setCompletedExpanded((v) => !v)}
                aria-expanded={completedExpanded}
              >
                <span className="task-completed-section__label">
                  Completed · {sortedCompleted.length} {completedExpanded ? '▾' : '▸'}
                </span>
              </button>
              {completedExpanded && (
                <div className="task-completed-section__list">
                  {renderCompletedByDay()}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {showTaskForm && (
        <TaskForm
          initialTitle={quickTitle.trim()}
          onSave={async (data) => {
            const taskId = await onAddTask(data);
            setShowTaskForm(false);
            revealCreatedTask(taskId, data.title);
          }}
          onCancel={() => setShowTaskForm(false)}
          projects={projects}
          onCreateProject={onCreateProject}
          defaultProjectId={defaultProjectId}
        />
      )}

      {editingTask && (
        <TaskForm
          task={editingTask}
          onSave={(data) => {
            onUpdateTask(editingTask.id, data);
            setEditingTask(null);
          }}
          onCancel={() => setEditingTask(null)}
          projects={projects}
          onCreateProject={onCreateProject}
          defaultProjectId={editingTask.projectId || defaultProjectId}
        />
      )}
    </div>

    <div
      className="zen-split-handle zen-split-handle--editor"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize task editor"
      onPointerDown={(event) => beginEditorResize(event, { invert: true })}
    />

    <section
      className={`task-workspace-pane${detailTaskLive ? ' has-task' : ''}`}
      aria-label="Task details"
      style={{ flex: `0 0 ${editorWidth}px`, width: editorWidth, maxWidth: editorWidth }}
    >
      {detailTaskLive ? (
        <TaskDetailPanel
          variant="workspace"
          task={detailTaskLive}
          projects={projects}
          onClose={() => setDetailTask(null)}
          onUpdateFields={onUpdateTaskFields}
          onToggleComplete={onToggleComplete}
          onStartFocus={onStartFocusMode}
          onDelete={(taskId) => onDeleteTask?.(taskId, { alreadyConfirmed: true })}
          onRestore={onRestoreTask}
          onEditTask={(current) => setEditingTask(current)}
        />
      ) : (
        <div className="task-workspace-empty" role="status">
          <p className="task-workspace-empty__title">Select a task</p>
          <p className="task-workspace-empty__copy">
            Choose a task from the list to write notes and work through its checklist.
          </p>
        </div>
      )}
    </section>
    </div>
  );
});

TaskManager.displayName = 'TaskManager';

export default TaskManager;
