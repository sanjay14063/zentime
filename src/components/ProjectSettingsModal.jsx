import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { HiX } from 'react-icons/hi';
import {
  PROJECT_COLOR_OPTIONS,
  PROJECT_ICON_OPTIONS,
  PROJECT_PRIORITIES,
  SCHEDULING_PREFERENCES,
  normalizeDefaultTaskSettings,
  normalizePreferredWorkingTimes,
  normalizeProjectFromDb,
  normalizeProjectPriority,
  normalizeSchedulingPreference,
  normalizeWeeklyTimeTargetMinutes,
  serializeProjectForDb,
} from '../services/projectModel';
import GlideSelect from './GlideSelect';
import './ProjectSettingsModal.css';

const DAY_OPTIONS = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
];

const minutesToTimeValue = (minutes) => {
  if (!Number.isFinite(minutes)) return '09:00';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const timeValueToMinutes = (value) => {
  if (!value || !value.includes(':')) return null;
  const [h, m] = value.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
};

const emptyTimeRow = () => ({
  dayOfWeek: 1,
  startMinutes: 17 * 60,
  endMinutes: 20 * 60,
});

const buildProjectPayload = (state, hoursStr, minsStr, showDefaults) => {
  const hours = hoursStr === '' ? 0 : Number(hoursStr);
  const mins = minsStr === '' ? 0 : Number(minsStr);
  let weeklyTimeTargetMinutes = null;
  if (hoursStr !== '' || minsStr !== '') {
    const total = (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(mins) ? mins : 0);
    weeklyTimeTargetMinutes = normalizeWeeklyTimeTargetMinutes(total);
  }

  const preferredWorkingTimes = state.preferredWorkingTimes?.length
    ? normalizePreferredWorkingTimes(state.preferredWorkingTimes)
    : null;

  const defaultTaskSettings = showDefaults
    ? normalizeDefaultTaskSettings(state.defaultTaskSettings)
    : null;

  return {
    ...state,
    weeklyTimeTargetMinutes,
    preferredWorkingTimes,
    defaultTaskSettings,
  };
};

const ProjectSettingsModal = ({
  project,
  open,
  onClose,
  onSave,
  onArchive,
  onDelete,
}) => {
  const [form, setForm] = useState(null);
  const [weeklyHours, setWeeklyHours] = useState('');
  const [weeklyMinutes, setWeeklyMinutes] = useState('');
  const [showDefaults, setShowDefaults] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !project) return;
    const normalized = normalizeProjectFromDb(project);
    setForm({
      ...normalized,
      preferredWorkingTimes: normalized.preferredWorkingTimes
        ? normalized.preferredWorkingTimes.map((row) => ({ ...row }))
        : [],
      defaultTaskSettings: normalized.defaultTaskSettings
        ? { ...normalized.defaultTaskSettings }
        : {},
    });
    const total = normalized.weeklyTimeTargetMinutes;
    if (total != null && total > 0) {
      setWeeklyHours(String(Math.floor(total / 60)));
      setWeeklyMinutes(String(total % 60));
    } else {
      setWeeklyHours('');
      setWeeklyMinutes('');
    }
    setShowDefaults(Boolean(normalized.defaultTaskSettings));
    setError('');
    setSaving(false);
  }, [open, project]);

  const dirty = useMemo(() => {
    if (!form || !project) return false;
    try {
      const payload = buildProjectPayload(form, weeklyHours, weeklyMinutes, showDefaults);
      const serialized = serializeProjectForDb(payload, project.userId || 'local');
      const current = normalizeProjectFromDb(project);
      const currentSerialized = serializeProjectForDb(current, project.userId || 'local');
      return JSON.stringify(serialized) !== JSON.stringify(currentSerialized);
    } catch {
      return true;
    }
  }, [form, project, weeklyHours, weeklyMinutes, showDefaults]);

  const handleClose = () => {
    if (saving) return;
    onClose?.();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!form || saving) return;

    if (!form.name.trim()) {
      setError('Project name is required');
      return;
    }

    try {
      setSaving(true);
      setError('');
      const payload = buildProjectPayload(form, weeklyHours, weeklyMinutes, showDefaults);
      await onSave(payload);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Failed to save project settings');
      setSaving(false);
    }
  };

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (error) setError('');
  };

  const updateDefault = (key, value) => {
    setForm((prev) => ({
      ...prev,
      defaultTaskSettings: { ...(prev.defaultTaskSettings || {}), [key]: value },
    }));
  };

  const addTimeRow = () => {
    setForm((prev) => ({
      ...prev,
      preferredWorkingTimes: [...(prev.preferredWorkingTimes || []), emptyTimeRow()],
    }));
  };

  const updateTimeRow = (index, patch) => {
    setForm((prev) => {
      const rows = [...(prev.preferredWorkingTimes || [])];
      rows[index] = { ...rows[index], ...patch };
      return { ...prev, preferredWorkingTimes: rows };
    });
  };

  const removeTimeRow = (index) => {
    setForm((prev) => ({
      ...prev,
      preferredWorkingTimes: (prev.preferredWorkingTimes || []).filter((_, i) => i !== index),
    }));
  };

  if (!open || !form) return null;

  return (
    <AnimatePresence>
      <motion.div
        className="zen-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={handleClose}
        style={{ zIndex: 1000 }}
      >
        <motion.div
          className="zen-dialog project-settings-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="project-settings-title"
        >
          <header className="zen-dialog__header">
            <h2 id="project-settings-title" className="zen-dialog__title">Project Settings</h2>
            <button type="button" onClick={handleClose} className="btn-icon" aria-label="Close">
              <HiX />
            </button>
          </header>

          <form onSubmit={handleSubmit} className="zen-form" style={{ maxHeight: 'min(72vh, 640px)', overflowY: 'auto' }}>
            {error && <p className="zen-dialog__error">{error}</p>}

            <div className="project-settings-modal__section">
              <div className="project-settings-modal__identity">
                <div className="project-settings-modal__name">
                  <label className="zen-label" htmlFor="project-name">Name *</label>
                  <input
                    id="project-name"
                    type="text"
                    className="zen-input"
                    value={form.name}
                    onChange={(e) => updateField('name', e.target.value)}
                    maxLength={80}
                    required
                  />
                </div>

                <div className="project-settings-modal__icon-color">
                  <span className="metadata-label">Icon</span>
                  <div className="project-settings-modal__icon-grid">
                    {PROJECT_ICON_OPTIONS.map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        className={`project-settings-modal__icon-btn${form.icon === opt.value ? ' is-selected' : ''}`}
                        onClick={() => updateField('icon', opt.value || null)}
                        aria-label={opt.label}
                        title={opt.label}
                      >
                        {opt.value || '—'}
                      </button>
                    ))}
                  </div>
                  <span className="metadata-label">Color</span>
                  <div className="project-settings-modal__color-grid">
                    <button
                      type="button"
                      className={`project-settings-modal__color-btn${!form.color ? ' is-selected' : ''}`}
                      onClick={() => updateField('color', null)}
                      aria-label="No color"
                      title="None"
                    >
                      —
                    </button>
                    {PROJECT_COLOR_OPTIONS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`project-settings-modal__color-btn${form.color === color ? ' is-selected' : ''}`}
                        style={{ backgroundColor: color }}
                        onClick={() => updateField('color', color)}
                        aria-label={`Color ${color}`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="project-settings-modal__section">
              <label className="zen-label" htmlFor="project-description">Description</label>
              <textarea
                id="project-description"
                className="zen-input"
                rows={3}
                value={form.description || ''}
                onChange={(e) => updateField('description', e.target.value || null)}
                placeholder="Optional project notes..."
                maxLength={500}
              />
            </div>

            <div className="project-settings-modal__section">
              <p className="project-settings-modal__section-title">Priority</p>
              <div className="project-settings-modal__segmented">
                {PROJECT_PRIORITIES.map((level) => (
                  <button
                    key={level}
                    type="button"
                    className={`project-settings-modal__segment${form.priority === level ? ' is-active' : ''}`}
                    onClick={() => updateField('priority', level)}
                  >
                    {level.charAt(0).toUpperCase() + level.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            <div className="project-settings-modal__section">
              <label className="zen-label" htmlFor="project-deadline">Deadline</label>
              <div className="project-settings-modal__deadline-row">
                <input
                  id="project-deadline"
                  type="date"
                  className="zen-input"
                  value={form.deadline ? form.deadline.split('T')[0] : ''}
                  onChange={(e) => updateField('deadline', e.target.value || null)}
                />
                {form.deadline && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => updateField('deadline', null)}
                  >
                    Clear
                  </button>
                )}
              </div>
              <p className="project-settings-modal__hint">Optional — leave empty for no deadline.</p>
            </div>

            <div className="project-settings-modal__section">
              <label className="zen-label">Weekly time target</label>
              <div className="project-settings-modal__duration-row">
                <input
                  type="number"
                  min="0"
                  max="40"
                  className="zen-input"
                  value={weeklyHours}
                  onChange={(e) => setWeeklyHours(e.target.value)}
                  placeholder="0"
                  aria-label="Weekly target hours"
                />
                <span className="project-settings-modal__hint">hours</span>
                <input
                  type="number"
                  min="0"
                  max="59"
                  className="zen-input"
                  value={weeklyMinutes}
                  onChange={(e) => setWeeklyMinutes(e.target.value)}
                  placeholder="0"
                  aria-label="Weekly target minutes"
                />
                <span className="project-settings-modal__hint">minutes</span>
              </div>
              <p className="project-settings-modal__hint">Optional scheduling target — not a hard requirement.</p>
            </div>

            <div className="project-settings-modal__section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--spacing-2)' }}>
                <p className="project-settings-modal__section-title" style={{ margin: 0 }}>Preferred working times</p>
                <button type="button" className="btn btn-ghost btn-sm" onClick={addTimeRow}>
                  Add period
                </button>
              </div>
              <div className="project-settings-modal__times">
                {(form.preferredWorkingTimes || []).length === 0 && (
                  <p className="project-settings-modal__hint">No preferences — scheduler may use any available time.</p>
                )}
                {(form.preferredWorkingTimes || []).map((row, index) => (
                  <div key={`${row.dayOfWeek}-${index}`} className="project-settings-modal__time-row">
                    <GlideSelect
                      fullWidth
                      size="sm"
                      ariaLabel="Day of week"
                      value={row.dayOfWeek}
                      options={DAY_OPTIONS}
                      onChange={(next) => updateTimeRow(index, { dayOfWeek: Number(next) })}
                      rememberPosition
                    />
                    <input
                      type="time"
                      className="zen-input"
                      value={minutesToTimeValue(row.startMinutes)}
                      onChange={(e) => {
                        const mins = timeValueToMinutes(e.target.value);
                        if (mins != null) updateTimeRow(index, { startMinutes: mins });
                      }}
                      aria-label="Start time"
                    />
                    <input
                      type="time"
                      className="zen-input"
                      value={minutesToTimeValue(row.endMinutes)}
                      onChange={(e) => {
                        const mins = timeValueToMinutes(e.target.value);
                        if (mins != null) updateTimeRow(index, { endMinutes: mins });
                      }}
                      aria-label="End time"
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => removeTimeRow(index)}
                      aria-label="Remove period"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="project-settings-modal__section">
              <p className="project-settings-modal__section-title">Scheduling</p>
              <div className="project-settings-modal__radio-group">
                {SCHEDULING_PREFERENCES.map((pref) => (
                  <label
                    key={pref}
                    className={`project-settings-modal__radio${form.schedulingPreference === pref ? ' is-active' : ''}`}
                  >
                    <input
                      type="radio"
                      name="schedulingPreference"
                      value={pref}
                      checked={form.schedulingPreference === pref}
                      onChange={() => updateField('schedulingPreference', normalizeSchedulingPreference(pref))}
                    />
                    <div>
                      <div className="project-settings-modal__radio-title">
                        {pref === 'flexible' ? 'Flexible' : 'Deadline-focused'}
                      </div>
                      <div className="project-settings-modal__radio-desc">
                        {pref === 'flexible'
                          ? 'Tasks follow general priority, energy, and availability.'
                          : 'As the project deadline nears, remaining work gets higher priority.'}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="project-settings-modal__section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--spacing-2)' }}>
                <p className="project-settings-modal__section-title" style={{ margin: 0 }}>Default task settings</p>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowDefaults((v) => !v)}
                >
                  {showDefaults ? 'Disable' : 'Configure'}
                </button>
              </div>
              {showDefaults && (
                <div className="project-settings-modal__defaults">
                  <div>
                    <label className="zen-label" htmlFor="default-priority">Default priority (1–5)</label>
                    <input
                      id="default-priority"
                      type="number"
                      min="1"
                      max="5"
                      className="zen-input"
                      value={form.defaultTaskSettings?.priority ?? ''}
                      onChange={(e) => updateDefault('priority', e.target.value === '' ? undefined : Number(e.target.value))}
                      placeholder="3"
                    />
                  </div>
                  <div>
                    <label className="zen-label" htmlFor="default-duration">Default duration (minutes)</label>
                    <input
                      id="default-duration"
                      type="number"
                      min="1"
                      className="zen-input"
                      value={form.defaultTaskSettings?.estimatedDuration ?? ''}
                      onChange={(e) => updateDefault('estimatedDuration', e.target.value === '' ? undefined : Number(e.target.value))}
                      placeholder="45"
                    />
                  </div>
                  <div>
                    <label className="zen-label" htmlFor="default-difficulty">Default difficulty</label>
                    <GlideSelect
                      id="default-difficulty"
                      fullWidth
                      ariaLabel="Default difficulty"
                      value={form.defaultTaskSettings?.difficulty || ''}
                      options={[
                        { value: '', label: 'No default' },
                        { value: 'low', label: 'Low' },
                        { value: 'medium', label: 'Medium' },
                        { value: 'high', label: 'High' },
                      ]}
                      onChange={(next) => updateDefault('difficulty', next || undefined)}
                      rememberPosition
                    />
                  </div>
                  <p className="project-settings-modal__hint">New tasks inherit these — you can override on each task.</p>
                </div>
              )}
            </div>

            <div className="project-settings-modal__danger">
              <p className="project-settings-modal__section-title">Danger zone</p>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                onClick={() => onArchive?.(form)}
              >
                Archive project
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={saving}
                onClick={() => onDelete?.(form)}
              >
                Delete project
              </button>
            </div>

            <div className="project-settings-modal__footer">
              <button type="button" className="btn btn-secondary" onClick={handleClose} disabled={saving}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving || !dirty}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default ProjectSettingsModal;
