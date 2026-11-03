import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HiX } from 'react-icons/hi';
import { backdropMotion, modalMotion } from '../ui/motionPresets';
import {
  parseNaturalLanguageTaskInput,
  mergeAutofillFields,
} from '../services/taskBehaviorEngine';
import { resolveDurationDisplay } from '../services/durationDisplay';
import { captureEstimateMetadataForTask } from '../services/taskExecutionMetadata';
import { normalizeDescription, serializeSubtasks } from '../services/subtasks';
import GlideSelect from './GlideSelect';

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
  const [description, setDescription] = useState('');
  const [subtasks, setSubtasks] = useState([]);
  const [tagDraft, setTagDraft] = useState('');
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
      return [...projects.values()]
        .filter((p) => !p.archived)
        .sort((a, b) =>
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
      setTagDraft('');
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
      setTagDraft('');
    }
  }, [task, defaultProjectId, initialTitle]);

  useEffect(() => {
    if (task) return;
    if (!projectId) return;
    const project = projects instanceof Map ? projects.get(projectId) : null;
    const defaults = project?.defaultTaskSettings;
    if (!defaults) return;

    if (!touchedRef.current.priority && defaults.priority != null) {
      setPriority(defaults.priority);
    }
    if (!touchedRef.current.duration && defaults.estimatedDuration != null) {
      setDuration(String(defaults.estimatedDuration));
    }
    if (!touchedRef.current.difficulty && defaults.difficulty) {
      setDifficulty(defaults.difficulty);
    }
  }, [projectId, projects, task]);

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
        {...backdropMotion}
        onClick={onCancel}
        className="zen-overlay"
        style={{ zIndex: 1500 }}
      >
        <motion.div
          {...modalMotion}
          onClick={(e) => e.stopPropagation()}
          className="zen-dialog"
          style={{ width: 'min(100%, 480px)', maxWidth: '480px' }}
        >
          <header className="zen-dialog__header">
            <h2 className="zen-dialog__title">{task ? 'Edit task' : 'Add task'}</h2>
            <button type="button" onClick={onCancel} className="btn-icon" aria-label="Close">
              <HiX />
            </button>
          </header>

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
              className="btn btn-ghost btn-sm"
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
                <GlideSelect
                  id="difficulty"
                  fullWidth
                  ariaLabel="Difficulty"
                  value={difficulty}
                  options={[
                    { value: 'low', label: 'Low' },
                    { value: 'medium', label: 'Medium' },
                    { value: 'high', label: 'High' },
                  ]}
                  onChange={(next) => {
                    touchedRef.current.difficulty = true;
                    setDifficulty(next);
                  }}
                  rememberPosition
                />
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
            <GlideSelect
              id="projectId"
              fullWidth
              ariaLabel="Project"
              value={projectId}
              options={[
                { value: '', label: 'No project' },
                ...projectList.map((p) => ({
                  value: p.id,
                  label: p.name || 'Untitled',
                })),
              ]}
              onChange={(next) => setProjectId(next)}
              rememberPosition
            />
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
                  className="btn btn-ghost btn-sm"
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
            <div className="tag-editor">
              {tagsInput.split(',').map((t) => t.trim()).filter(Boolean).map((tag) => (
                <span key={tag} className="tag">
                  {tag}
                  <button
                    type="button"
                    className="tag__remove"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() => {
                      touchedRef.current.tags = true;
                      const next = tagsInput
                        .split(',')
                        .map((item) => item.trim())
                        .filter(Boolean)
                        .filter((item) => item !== tag);
                      setTagsInput(next.join(', '));
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                id="tags"
                type="text"
                className="tag-editor__input"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    const next = tagDraft.trim().replace(/,$/, '');
                    if (!next) return;
                    const existing = tagsInput.split(',').map((item) => item.trim()).filter(Boolean);
                    if (existing.some((item) => item.toLowerCase() === next.toLowerCase())) {
                      setTagDraft('');
                      return;
                    }
                    touchedRef.current.tags = true;
                    setTagsInput([...existing, next].join(', '));
                    setTagDraft('');
                  }
                  if (e.key === 'Backspace' && !tagDraft) {
                    const existing = tagsInput.split(',').map((item) => item.trim()).filter(Boolean);
                    if (!existing.length) return;
                    touchedRef.current.tags = true;
                    setTagsInput(existing.slice(0, -1).join(', '));
                  }
                }}
                onBlur={() => {
                  const next = tagDraft.trim();
                  if (!next) return;
                  const existing = tagsInput.split(',').map((item) => item.trim()).filter(Boolean);
                  if (!existing.some((item) => item.toLowerCase() === next.toLowerCase())) {
                    touchedRef.current.tags = true;
                    setTagsInput([...existing, next].join(', '));
                  }
                  setTagDraft('');
                }}
                placeholder={tagsInput.trim() ? 'Add tag' : 'Type a tag, then Enter'}
              />
            </div>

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

            {error && <p className="zen-form__error">{error}</p>}

            <div className="zen-form__actions">
              <button type="button" onClick={onCancel} className="btn btn-ghost">
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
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
