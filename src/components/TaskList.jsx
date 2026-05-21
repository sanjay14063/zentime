import React, { useState } from 'react';
import {
  DndContext,
  closestCenter,
  useSensors,
  useSensor,
  PointerSensor
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import '../TaskList.css';

// Sub-component for each sortable task item
const SortableTaskItem = ({ task, onToggleComplete, onDeleteTask }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: task.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={`task-item ${task.completed ? 'completed' : ''}`}
    >
      <span onClick={() => onToggleComplete(task.id)}>{task.text}</span>
      <button 
        className="delete-button" 
        onClick={(e) => {
          e.stopPropagation(); // Prevents toggle complete from firing
          onDeleteTask(task.id);
        }}
      >
        &times;
      </button>
    </li>
  );
};

const TaskList = () => {
  const [tasks, setTasks] = useState([
    { id: 1, text: 'Build ZenTime UI', completed: false, category: 'Work' },
    { id: 2, text: 'Study for math test', completed: true, category: 'Study' },
    { id: 3, text: 'Workout', completed: false, category: 'Personal' },
  ]);
  const [newTask, setNewTask] = useState('');

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8, // Require pointer to move 8 pixels before dragging starts
      },
    })
  );

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (active.id !== over.id) {
      setTasks((items) => {
        const oldIndex = items.findIndex((item) => item.id === active.id);
        const newIndex = items.findIndex((item) => item.id === over.id);
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  };

  const handleAddTask = (e) => {
    e.preventDefault();
    if (newTask.trim()) {
      setTasks(prevTasks => [
        ...prevTasks,
        { id: Date.now(), text: newTask, completed: false, category: 'Personal' }
      ]);
      setNewTask('');
    }
  };

  const handleToggleComplete = (id) => {
    setTasks(prevTasks =>
      prevTasks.map(task =>
        task.id === id ? { ...task, completed: !task.completed } : task
      )
    );
  };

  const handleDeleteTask = (id) => {
    setTasks(prevTasks => prevTasks.filter(task => task.id !== id));
  };

  return (
    <div className="task-list-container">
      <h2>My Tasks</h2>
      <form onSubmit={handleAddTask}>
        <input
          type="text"
          value={newTask}
          onChange={(e) => setNewTask(e.target.value)}
          placeholder="Add a new task..."
        />
        <button type="submit">Add Task</button>
      </form>
      <DndContext 
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={tasks}
          strategy={verticalListSortingStrategy}
        >
          <ul className="task-list-ul">
            {tasks.map(task => (
              <SortableTaskItem
                key={task.id}
                task={task}
                onToggleComplete={handleToggleComplete}
                onDeleteTask={handleDeleteTask}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </div>
  );
};

export default TaskList;