import React, { useMemo, useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  DndContext,
  closestCenter,
  useSensors,
  useSensor,
  PointerSensor,
  DragOverlay,
} from '@dnd-kit/core';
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
import { useToast } from '../contexts/ToastContext';
import { playSound, SOUND_EVENTS } from '../services/soundEngine';
import './TaskManager.css';

const TaskManager = ({
  focusTasks,
  secondaryTasks,
  otherTasks,
  completedTasks = [],
  onAddTask,
  onUpdateTask,
  onDeleteTask,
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
}) => {
  const { show: showToast } = useToast();
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [orderedIds, setOrderedIds] = useState([]);
  const [highlightedId, setHighlightedId] = useState(null);
  const [completingId, setCompletingId] = useState(null);
  const [completedExpanded, setCompletedExpanded] = useState(false);
  const [detailTask, setDetailTask] = useState(null);
  const highlightTimerRef = useRef(null);
  const completingTimerRef = useRef(null);
  const quickInputRef = useRef(null);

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

  const detailTaskLive = useMemo(() => {
    if (!detailTask?.id) return null;
    return [...allActiveTasks, ...completedTasks].find((t) => t.id === detailTask.id) || detailTask;
  }, [detailTask, allActiveTasks, completedTasks]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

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
    const task = [...allActiveTasks, ...completedTasks].find((t) => t.id === taskId);
    const willComplete = task && !task.completed;

    if (willComplete) {
      setCompletingId(taskId);
      if (completingTimerRef.current) window.clearTimeout(completingTimerRef.current);
      completingTimerRef.current = window.setTimeout(() => setCompletingId(null), 450);
    }

    await onToggleComplete(taskId, { silent: willComplete });
  };

  const handleDragEnd = async (event) => {
    const { active, over } = event;
    setActiveId(null);
    if (!over || active.id === over.id) return;

    const oldIndex = orderedIds.indexOf(active.id);
    const newIndex = orderedIds.indexOf(over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const nextIds = arrayMove(orderedIds, oldIndex, newIndex);
    setOrderedIds(nextIds);
    if (onReorderTasks) {
      await onReorderTasks(nextIds);
    }
  };

  const renderActiveTask = (task) => {
    const priorityInfo = priorityById.get(task.id);
    return (
      <TaskItem
        key={task.id}
        task={task}
        onToggleComplete={handleToggleComplete}
        onEdit={() => setEditingTask(task)}
        onDelete={onDeleteTask}
        onStartFocusMode={onStartFocusMode}
        onOpenDetail={setDetailTask}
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
      onToggleComplete={handleToggleComplete}
      onEdit={() => setEditingTask(task)}
      onDelete={onDeleteTask}
      onOpenDetail={setDetailTask}
      showCompletedMeta
    />
  );

  return (
    <div className="task-manager">
      <form className="task-capture" onSubmit={handleQuickAdd}>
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

      {orderedTasks.length === 0 ? (
        <div className="task-list__empty">
          Nothing here yet. Type above and press Enter to capture your first task.
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={(e) => setActiveId(e.active.id)}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={orderedIds} strategy={verticalListSortingStrategy}>
            <div className="task-list">
              {orderedTasks.map(renderActiveTask)}
            </div>
          </SortableContext>
          <DragOverlay>
            {activeId ? <TaskItem task={taskById.get(activeId)} isDragging /> : null}
          </DragOverlay>
        </DndContext>
      )}

      {sortedCompleted.length > 0 && (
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
          <AnimatePresence initial={false}>
            {completedExpanded && (
              <motion.div
                className="task-completed-section__list"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
              >
                {sortedCompleted.map(renderCompletedTask)}
              </motion.div>
            )}
          </AnimatePresence>
        </section>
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

      {detailTaskLive && (
        <TaskDetailPanel
          task={detailTaskLive}
          projects={projects}
          onClose={() => setDetailTask(null)}
          onUpdateFields={onUpdateTaskFields}
          onToggleComplete={onToggleComplete}
          onStartFocus={onStartFocusMode}
          onDelete={onDeleteTask}
        />
      )}
    </div>
  );
};

export default TaskManager;
