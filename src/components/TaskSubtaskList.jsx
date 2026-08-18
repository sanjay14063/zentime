import React, { useMemo, useState } from 'react';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { HiCheck, HiPlus, HiTrash, HiMenu } from 'react-icons/hi';
import {
  createSubtask,
  getSubtaskProgress,
  normalizeSubtasks,
  removeSubtask,
  reorderSubtasks,
  toggleSubtask,
  updateSubtask,
} from '../services/subtasks';
import './TaskSubtaskList.css';

function SortableSubtaskRow({
  subtask,
  readOnly,
  onToggle,
  onUpdate,
  onDelete,
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: subtask.id, disabled: readOnly });

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(subtask.title);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const commitTitle = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== subtask.title) {
      onUpdate(subtask.id, { title: trimmed });
    } else {
      setDraft(subtask.title);
    }
    setEditing(false);
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`task-subtask-row${subtask.completed ? ' task-subtask-row--done' : ''}`}
    >
      {!readOnly && (
        <button
          type="button"
          className="task-subtask-row__drag"
          aria-label="Reorder subtask"
          {...attributes}
          {...listeners}
        >
          <HiMenu aria-hidden="true" />
        </button>
      )}

      <button
        type="button"
        className="task-subtask-row__check"
        onClick={() => onToggle(subtask.id)}
        aria-label={subtask.completed ? 'Mark incomplete' : 'Mark complete'}
        disabled={readOnly}
      >
        {subtask.completed && <HiCheck aria-hidden="true" />}
      </button>

      {editing && !readOnly ? (
        <input
          type="text"
          className="task-subtask-row__input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitTitle();
            if (e.key === 'Escape') {
              setDraft(subtask.title);
              setEditing(false);
            }
          }}
          autoFocus
        />
      ) : (
        <span
          className="task-subtask-row__title"
          onClick={() => !readOnly && setEditing(true)}
          role={readOnly ? undefined : 'button'}
          tabIndex={readOnly ? undefined : 0}
          onKeyDown={(e) => {
            if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              setEditing(true);
            }
          }}
        >
          {subtask.title}
        </span>
      )}

      {!readOnly && (
        <button
          type="button"
          className="task-subtask-row__delete"
          onClick={() => onDelete(subtask.id)}
          aria-label="Delete subtask"
        >
          <HiTrash aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/**
 * Embedded subtask checklist for task detail views.
 */
export default function TaskSubtaskList({
  subtasks = [],
  onChange,
  readOnly = false,
}) {
  const [newTitle, setNewTitle] = useState('');
  const normalized = useMemo(() => normalizeSubtasks(subtasks), [subtasks]);
  const progress = getSubtaskProgress(normalized);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const emit = (next) => onChange?.(next);

  const handleAdd = (e) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const item = createSubtask(title, { order: normalized.length });
    emit([...normalized, item]);
    setNewTitle('');
  };

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = normalized.map((s) => s.id);
    const oldIndex = ids.indexOf(active.id);
    const newIndex = ids.indexOf(over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    emit(reorderSubtasks(normalized, arrayMove(ids, oldIndex, newIndex)));
  };

  if (normalized.length === 0 && readOnly) return null;

  return (
    <section className="task-subtask-list" aria-label="Subtasks">
      {normalized.length > 0 && (
        <>
          {progress.label && (
            <p className="task-subtask-list__progress" aria-live="polite">
              {progress.label} completed
            </p>
          )}

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={normalized.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <div className="task-subtask-list__items">
                {normalized.map((subtask) => (
                  <SortableSubtaskRow
                    key={subtask.id}
                    subtask={subtask}
                    readOnly={readOnly}
                    onToggle={(id) => emit(toggleSubtask(normalized, id))}
                    onUpdate={(id, patch) => emit(updateSubtask(normalized, id, patch))}
                    onDelete={(id) => emit(removeSubtask(normalized, id))}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </>
      )}

      {!readOnly && (
        <form className="task-subtask-list__add" onSubmit={handleAdd}>
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Add a step…"
            className="task-subtask-list__add-input"
            aria-label="New subtask"
          />
          <button
            type="submit"
            className="task-subtask-list__add-btn"
            disabled={!newTitle.trim()}
            aria-label="Add subtask"
          >
            <HiPlus aria-hidden="true" />
          </button>
        </form>
      )}
    </section>
  );
}
