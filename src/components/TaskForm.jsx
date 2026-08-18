import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HiX } from 'react-icons/hi';
import {
  parseNaturalLanguageTaskInput,
  mergeAutofillFields,
} from '../services/taskBehaviorEngine';
import { resolveDurationDisplay } from '../services/durationDisplay';
import { captureEstimateMetadataForTask } from '../services/taskExecutionMetadata';
import TaskRichTextEditor from './TaskRichTextEditor';
import TaskSubtaskList from './TaskSubtaskList';
import { normalizeDescription, serializeSubtasks } from '../services/subtasks';

const TaskForm = ({
  task,
  onSave,
  onCancel,
  projects = new Map(),
  onCreateProject,
  defaultProjectId = '',
  initialTitle = '',
}) => {
  const [title, setTitle] = useState(task?.title || initialTitle || '');
  const [duration, setDuration] = useState(
    task?.estimatedDuration != null && task?.estimatedDuration !== ''
      ? String(task.estimatedDuration)
      : ''
  );
  const [difficulty, setDifficulty] = useState(task?.difficulty || 'medium');
  const [priority, setPriority] = useState(task?.priority || 3);
  const [deadline, setDeadline] = useState(
    task?.deadline ? task.deadline.split('T')[0] : ''
  );
  const [error, setError] = useState('');
  const [projectId, setProjectId] = useState(task?.projectId || defaultProjectId || '');
  const [tagsInput, setTagsInput] = useState(
    Array.isArray(task?.tags) ? task.tags.join(', ') : ''
  );
  const [newProjectName, setNewProjectName] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [description, setDescription] = useState('');
  const [subtasks, setSubtasks] = useState([]);
  const touchedRef = useRef({
    title: false,
    duration: false,
    difficulty: false,
    priority: false,
    deadline: false,
    tags: false,
  });

  const durationPreview = useMemo(() => {
    const previewTask = {
      title: title.trim() || task?.title || '',
      estimatedDuration: duration === '' ? null : Number(duration),
      durationSource: duration !== '' ? 'USER' : task?.durationSource,
      durationConfidence: duration !== '' ? 'HIGH' : task?.durationConfidence,
      projectId: projectId || task?.projectId || null,
    };
    return resolveDurationDisplay(previewTask);
  }, [title, duration, projectId, task]);

  const projectList = useMemo(() => {
    if (projects instanceof Map) {
      return [...projects.values()].sort((a, b) =>
        (a.name || '').localeCompare(b.name || '')
      );
    }
    return [];
  }, [projects]);

  useEffect(() => {
    touchedRef.current = {
      title: false,
      duration: false,
      difficulty: false,
      priority: false,
      deadline: false,
      tags: false,
    };

    if (task) {
      touchedRef.current = {
        title: true,
        duration: true,
        difficulty: true,
        priority: true,
        deadline: true,
        tags: true,
      };
      setTitle(task.title || '');
      setDuration(
        task.estimatedDuration != null ? String(task.estimatedDuration) : ''
      );
      setDifficulty(task.difficulty || 'medium');
      setPriority(task.priority || 3);
      setDeadline(task.deadline ? task.deadline.split('T')[0] : '');
      setProjectId(task.projectId || '');
      setTagsInput(Array.isArray(task.tags) ? task.tags.join(', ') : '');
      setDescription(task.description || '');
      setSubtasks(task.subtasks || []);
      setShowDetails(Boolean(task.description || task.subtasks?.length));
    } else {
      setTitle(initialTitle || '');
      setProjectId(defaultProjectId || '');
      setTagsInput('');
      setDuration('');
      setDeadline('');
      setDifficulty('medium');
      setPriority(3);
      setDescription('');
      setSubtasks([]);
      setShowDetails(false);
    }
  }, [task, defaultProjectId, initialTitle]);

  const buildPayload = (parsed = null) => {
    const merged = mergeAutofillFields(
      {
        title: title.trim(),
        deadline: deadline ? new Date(deadline).toISOString() : null,
        estimatedDuration: duration === '' ? null : Number(duration),
        difficulty,
        priority: Number(priority),
        tags: tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      },
      parsed
    );

    const finalTitle = merged.title || parsed?.title || '';
    const durationValue =
      merged.estimatedDuration != null && merged.estimatedDuration !== ''
        ? Number(merged.estimatedDuration)
        : null;

    const estimateMeta = Number.isFinite(durationValue)
      ? {
        estimateSource: 'USER',
        estimateConfidence: 'HIGH',
        durationSource: 'USER',
        durationConfidence: 'HIGH',
      }
      : captureEstimateMetadataForTask({
        title: finalTitle,
        projectId: projectId || null,
      });

    return {
      title: finalTitle,
      deadline: merged.deadline,
      priority: Number(merged.priority ?? priority),
      estimatedDuration: Number.isFinite(durationValue) ? durationValue : estimateMeta.estimatedDuration,
      estimateSource: estimateMeta.estimateSource,
      estimateConfidence: estimateMeta.estimateConfidence,
      durationSource: estimateMeta.durationSource ?? null,
      durationConfidence: estimateMeta.durationConfidence ?? null,
      difficulty: merged.difficulty || difficulty,
      quickInput: title.trim() || null,
      rawInput: title.trim() || null,
      projectId: projectId || null,
      tags: merged.tags?.length
        ? merged.tags
        : tagsInput.split(',').map((t) => t.trim()).filter(Boolean),
      description: normalizeDescription(description) || null,
      subtasks: serializeSubtasks(subtasks),
    };
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');

    const parsed = title.trim() ? parseNaturalLanguageTaskInput(title) : null;
    const taskData = buildPayload(parsed);

    if (!taskData.title) {
      setError('Task title is required.');
      return;
    }

    onSave(taskData);
  };

  const handleAutofill = () => {
    if (!title.trim()) return;
    const parsed = parseNaturalLanguageTaskInput(title);
    const touched = touchedRef.current;

    if (!touched.title && parsed.title) setTitle(parsed.title);
    if (!touched.deadline && parsed.deadline) {
      setDeadline(parsed.deadline.split('T')[0]);
    }
    if (!touched.duration && parsed.estimatedDuration != null) {
      setDuration(String(parsed.estimatedDuration));
    }
    if (!touched.difficulty && parsed.difficulty) {
      setDifficulty(parsed.difficulty);
    }
    if (!touched.priority && parsed.priority != null) {
      setPriority(parsed.priority);
    }
    if (!touched.tags && parsed.tags?.length) {
      setTagsInput(parsed.tags.join(', '));
    }
  };

  const handleCreateProject = async () => {
    const name = newProjectName.trim();
    if (!name || !onCreateProject) return;
    setCreatingProject(true);
    setError('');
    try {
      const id = await onCreateProject(name);
      if (id) setProjectId(id);
      setNewProjectName('');
    } catch (err) {
      console.error(err);
      setError(err?.message || 'Could not create project.');
    } finally {
      setCreatingProject(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onCancel}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.45)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: 'var(--spacing-4)',
        }}
      >
        <motion.div
          initial={{ scale: 0.98, y: 8 }}
          animate={{ scale: 1, y: 0 }}
          exit={{ scale: 0.98, y: 8 }}
          onClick={(e) => e.stopPropagation()}
          className="zen-modal"
          style={{
            maxWidth: '480px',
            width: '100%',
            maxHeight: '90vh',
            overflowY: 'auto',
          }}
        >
          <div className="zen-modal__header">
            <h2 className="zen-modal__title">{task ? 'Edit task' : 'Add task'}</h2>
            <button type="button" onClick={onCancel} className="zen-icon-btn" aria-label="Close">
              <HiX />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="zen-form">
            <label className="zen-label" htmlFor="title">Task</label>
            <input
              type="text"
              id="title"
              value={title}
              onChange={(e) => {
                touchedRef.current.title = true;
                setTitle(e.target.value);
              }}
              placeholder='e.g. Finish physics assignment by Friday 45m #study'
              className="zen-input"
              autoFocus
            />
            <button
              type="button"
              onClick={handleAutofill}
              className="zen-btn zen-btn--ghost zen-btn--sm"
              disabled={!title.trim()}
            >
              Autofill details
            </button>

            <div className="zen-form__row">
              <div>
                <label className="zen-label" htmlFor="duration">Duration (optional)</label>
                <input
                  id="duration"
                  type="number"
                  min="1"
                  step="1"
                  value={duration}
                  onChange={(e) => {
                    touchedRef.current.duration = true;
                    setDuration(e.target.value);
                  }}
                  placeholder="Leave blank to auto-estimate"
                  className="zen-input"
                />
              </div>
              <div>
                <label className="zen-label" htmlFor="difficulty">Difficulty</label>
                <select
                  id="difficulty"
                  value={difficulty}
                  onChange={(e) => {
                    touchedRef.current.difficulty = true;
                    setDifficulty(e.target.value);
                  }}
                  className="zen-input"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
            </div>

            <div className="zen-duration-detail">
              <div className="zen-duration-detail__label">Estimated Duration</div>
              <div className="zen-duration-detail__value">
                {duration !== ''
                  ? `${durationPreview.minutes} min`
                  : durationPreview.rangeLabel !== `${durationPreview.minutes} min`
                    ? `≈${durationPreview.rangeLabel}`
                    : `≈${durationPreview.minutes} min`}
              </div>
              <div className="zen-duration-detail__meta">
                {duration !== '' ? (
                  <>Source: User Provided</>
                ) : (
                  <>
                    Chosen: ≈{durationPreview.minutes} min · {durationPreview.sourceLabel}
                    {' · '}{durationPreview.durationConfidence} confidence
                  </>
                )}
              </div>
            </div>

            <label className="zen-label" htmlFor="projectId">Project</label>
            <select
              id="projectId"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="zen-input"
            >
              <option value="">No project</option>
              {projectList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name || 'Untitled'}
                </option>
              ))}
            </select>
            {onCreateProject && (
              <div className="zen-form__inline">
                <input
                  type="text"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="New project"
                  className="zen-input"
                />
                <button
                  type="button"
                  onClick={handleCreateProject}
                  disabled={creatingProject || !newProjectName.trim()}
                  className="zen-btn zen-btn--ghost zen-btn--sm"
                >
                  Create
                </button>
              </div>
            )}

            <label className="zen-label" htmlFor="priority">
              Priority ({priority}/5)
            </label>
            <input
              type="range"
              id="priority"
              min="1"
              max="5"
              value={priority}
              onChange={(e) => {
                touchedRef.current.priority = true;
                setPriority(Number(e.target.value));
              }}
            />

            <label className="zen-label" htmlFor="tags">Tags</label>
            <input
              type="text"
              id="tags"
              value={tagsInput}
              onChange={(e) => {
                touchedRef.current.tags = true;
                setTagsInput(e.target.value);
              }}
              placeholder="deep work, admin"
              className="zen-input"
            />

            <label className="zen-label" htmlFor="deadline">Deadline</label>
            <input
              id="deadline"
              type="date"
              value={deadline}
              onChange={(e) => {
                touchedRef.current.deadline = true;
                setDeadline(e.target.value);
              }}
              className="zen-input"
            />

            {!showDetails ? (
              <button
                type="button"
                className="zen-btn zen-btn--ghost zen-btn--sm task-form__details-toggle"
                onClick={() => setShowDetails(true)}
              >
                Add notes & steps
              </button>
            ) : (
              <div className="task-form__details">
                <label className="zen-label">Description</label>
                <TaskRichTextEditor
                  value={description}
                  onChange={setDescription}
                  placeholder="Context needed to execute this task…"
                />
                <label className="zen-label">Subtasks</label>
                <TaskSubtaskList subtasks={subtasks} onChange={setSubtasks} />
              </div>
            )}

            {error && <p className="zen-form__error">{error}</p>}

            <div className="zen-form__actions">
              <button type="button" onClick={onCancel} className="zen-btn zen-btn--ghost">
                Cancel
              </button>
              <button type="submit" className="zen-btn zen-btn--primary">
                {task ? 'Save' : 'Add task'}
              </button>
            </div>
          </form>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default TaskForm;
