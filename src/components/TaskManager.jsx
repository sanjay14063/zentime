import React, { useMemo, useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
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
import TaskItem from './TaskItem';
import TaskForm from './TaskForm';
import { parseNaturalLanguageTaskInput } from '../services/taskBehaviorEngine';
import { useToast } from '../contexts/ToastContext';
import { playSound, SOUND_EVENTS } from '../services/soundEngine';
import { HiPlus } from 'react-icons/hi';

const TaskManager = ({
  focusTasks,
  secondaryTasks,
  otherTasks,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
  onToggleComplete,
  onStartFocusMode,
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
  const highlightTimerRef = useRef(null);

  useEffect(() => {
    if (openTaskFormSignal > 0) setShowTaskForm(true);
  }, [openTaskFormSignal]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    },
    []
  );

  const allTasks = useMemo(
    () => [...focusTasks, ...secondaryTasks, ...otherTasks],
    [focusTasks, secondaryTasks, otherTasks]
  );

  const taskIdsSig = useMemo(() => allTasks.map((t) => t.id).join('|'), [allTasks]);

  useEffect(() => {
    setOrderedIds(allTasks.map((t) => t.id));
  }, [taskIdsSig, allTasks]);

  const taskById = useMemo(() => {
    const map = new Map();
    allTasks.forEach((t) => map.set(t.id, t));
    return map;
  }, [allTasks]);

  const orderedTasks = useMemo(
    () => orderedIds.map((id) => taskById.get(id)).filter(Boolean),
    [orderedIds, taskById]
  );

  const priorityById = useMemo(() => {
    const map = new Map();
    allPriorities.forEach((p) => map.set(p.taskId, p));
    return map;
  }, [allPriorities]);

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

    window.requestAnimationFrame(() => {
      const el = document.querySelector(`[data-task-id="${taskId}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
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

  const renderTask = (task) => {
    const priorityInfo = priorityById.get(task.id);
    return (
      <TaskItem
        key={task.id}
        task={task}
        onToggleComplete={onToggleComplete}
        onEdit={() => setEditingTask(task)}
        onDelete={onDeleteTask}
        onStartFocusMode={onStartFocusMode}
        priorityInfo={priorityInfo}
        showPriorityExplanation={showPriorityExplanations}
        isBlocked={priorityInfo?.blocked || task.isBlocked}
        blockedByTitle={task.blockedByTitle}
        isHighlighted={highlightedId === task.id}
      />
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      style={{
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--bg-color)',
      }}
    >
      <form className="zen-quick-add" onSubmit={handleQuickAdd}>
        <input
          type="text"
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          placeholder="Add a task — press Enter"
          aria-label="Add task"
        />
        <button
          type="button"
          className="zen-btn zen-btn--ghost zen-btn--sm"
          onClick={() => setShowTaskForm(true)}
        >
          <HiPlus style={{ marginRight: 4, verticalAlign: 'middle' }} />
          Details
        </button>
      </form>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {orderedTasks.length === 0 ? (
          <p style={{ padding: 'var(--spacing-6)', color: 'var(--text-color-light)', fontSize: 14 }}>
            No tasks match your filters. Type above and press Enter to add one.
          </p>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={(e) => setActiveId(e.active.id)}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={orderedIds} strategy={verticalListSortingStrategy}>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {orderedTasks.map(renderTask)}
              </div>
            </SortableContext>
            <DragOverlay>
              {activeId ? <TaskItem task={taskById.get(activeId)} isDragging /> : null}
            </DragOverlay>
          </DndContext>
        )}
      </div>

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
    </motion.div>
  );
};

export default TaskManager;
