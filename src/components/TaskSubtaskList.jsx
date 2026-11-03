import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  normalizeSubtasks,
  removeSubtask,
  reorderSubtasks,
  toggleSubtask,
  updateSubtask,
} from '../services/subtasks';
import { playSound, SOUND_EVENTS } from '../services/soundEngine';
import { loadUiPreferences } from '../services/userPreferences';
import './TaskSubtaskList.css';

function resizeTextarea(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.max(el.scrollHeight, 22)}px`;
}

function SortableSubtaskRow({
  subtask,
  readOnly,
  autoFocus,
  popping,
  onToggle,
  onUpdate,
  onDelete,
  onEnter,
  onBackspaceEmpty,
  onPopEnd,
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: subtask.id, disabled: readOnly });

  const [editing, setEditing] = useState(autoFocus || !subtask.title);
  const [draft, setDraft] = useState(subtask.title);
  const inputRef = useRef(null);
  const skipBlurCommitRef = useRef(false);

  useEffect(() => {
    setDraft(subtask.title);
  }, [subtask.title]);

  useEffect(() => {
    if (autoFocus) {
      setEditing(true);
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        const end = el.value.length;
        el.setSelectionRange(end, end);
        resizeTextarea(el);
      });
    }
  }, [autoFocus, subtask.id]);

  useEffect(() => {
    if (editing) resizeTextarea(inputRef.current);
  }, [editing, draft]);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const commitTitle = ({ keepEditing = false } = {}) => {
    const nextTitle = draft;
    if (!nextTitle.trim()) {
      onDelete(subtask.id);
      return;
    }
    onUpdate(subtask.id, { title: nextTitle });
    if (!keepEditing) setEditing(false);
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`task-subtask-row${subtask.completed ? ' task-subtask-row--done' : ''}${popping ? ' is-popping' : ''}`}
    >
      {!readOnly && (
        <button
          type="button"
          className="task-subtask-row__drag"
          aria-label="Reorder checklist item"
          data-sound="off"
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
        onAnimationEnd={onPopEnd}
        aria-label={subtask.completed ? 'Mark incomplete' : 'Mark complete'}
        disabled={readOnly}
        data-sound="off"
      >
        {subtask.completed && <HiCheck aria-hidden="true" />}
      </button>

      {editing && !readOnly ? (
        <textarea
          ref={inputRef}
          rows={1}
          className="task-subtask-row__input"
          value={draft}
          placeholder="Checklist item"
          onChange={(e) => {
            setDraft(e.target.value);
            resizeTextarea(e.target);
          }}
          onBlur={() => {
            if (skipBlurCommitRef.current) {
              skipBlurCommitRef.current = false;
              return;
            }
            commitTitle();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.stopPropagation();
              if (!draft.trim()) {
                skipBlurCommitRef.current = true;
                onDelete(subtask.id);
                return;
              }
              skipBlurCommitRef.current = true;
              onEnter?.(subtask.id, draft);
              setEditing(false);
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              skipBlurCommitRef.current = true;
              if (!draft.trim() && !subtask.title.trim()) {
                onDelete(subtask.id);
                return;
              }
              setDraft(subtask.title);
              setEditing(false);
            }
            if (e.key === 'Backspace' && draft === '') {
              e.preventDefault();
              skipBlurCommitRef.current = true;
              onBackspaceEmpty?.(subtask.id);
            }
          }}
        />
      ) : (
        <span
          className="task-subtask-row__title"
          onClick={() => !readOnly && setEditing(true)}
          role={readOnly ? undefined : 'textbox'}
          tabIndex={readOnly ? undefined : 0}
          onKeyDown={(e) => {
            if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              setEditing(true);
            }
          }}
        >
          {subtask.title || 'Untitled item'}
        </span>
      )}

      {!readOnly && (
        <button
          type="button"
          className="task-subtask-row__delete"
          onClick={() => onDelete(subtask.id)}
          aria-label="Remove checklist item"
          data-sound="off"
        >
          <HiTrash aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export default function TaskSubtaskList({
  subtasks = [],
  onChange,
  readOnly = false,
}) {
  const [focusId, setFocusId] = useState(null);
  const [popId, setPopId] = useState(null);
  const lastSoundRef = useRef({ id: null, at: 0 });
  const normalized = useMemo(() => normalizeSubtasks(subtasks), [subtasks]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const emit = (next) => onChange?.(next);

  const insertAfter = (list, afterId, title = '') => {
    const afterIndex = afterId ? list.findIndex((item) => item.id === afterId) : list.length - 1;
    const insertAt = afterId ? afterIndex + 1 : list.length;
    const item = createSubtask(title, { order: insertAt });
    const next = [
      ...list.slice(0, insertAt),
      item,
      ...list.slice(insertAt),
    ].map((entry, index) => ({ ...entry, order: index }));
    emit(next);
    setFocusId(item.id);
  };

  const addItem = (afterId = null) => {
    insertAfter(normalized, afterId);
  };

  const handleToggle = (id) => {
    const current = normalized.find((item) => item.id === id);
    const becomingComplete = current && !current.completed;
    emit(toggleSubtask(normalized, id));
    if (becomingComplete) {
      setPopId(id);
      const now = Date.now();
      const last = lastSoundRef.current;
      if (last.id !== id || now - last.at > 250) {
        lastSoundRef.current = { id, at: now };
        const prefs = loadUiPreferences();
        playSound(SOUND_EVENTS.CHECKLIST_COMPLETE, {
          enabled: prefs.checklistSounds !== false,
          volume: 0.18,
          theme: 'mild',
        });
      }
    }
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
    <section className="task-subtask-list" aria-label="Checklist">
      {normalized.length > 0 && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={normalized.map((s) => s.id)} strategy={verticalListSortingStrategy}>
            <div className="task-subtask-list__items">
              {normalized.map((subtask) => (
                <SortableSubtaskRow
                  key={subtask.id}
                  subtask={subtask}
                  readOnly={readOnly}
                  autoFocus={focusId === subtask.id}
                  popping={popId === subtask.id}
                  onToggle={handleToggle}
                  onUpdate={(id, patch) => emit(updateSubtask(normalized, id, patch))}
                  onDelete={(id) => emit(removeSubtask(normalized, id))}
                  onEnter={(id, title) => insertAfter(updateSubtask(normalized, id, { title }), id)}
                  onBackspaceEmpty={(id) => emit(removeSubtask(normalized, id))}
                  onPopEnd={() => setPopId((current) => (current === subtask.id ? null : current))}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {!readOnly && (
        <button
          type="button"
          className="task-subtask-list__add-btn"
          onClick={() => addItem()}
          data-sound="off"
        >
          <HiPlus aria-hidden="true" />
          Add item
        </button>
      )}
    </section>
  );
}
