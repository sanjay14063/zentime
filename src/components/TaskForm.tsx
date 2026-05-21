import React, { useState, useEffect } from 'react';
import './TaskForm.css';

const TaskForm = ({ task, projects, selectedProject, onSave, onCancel }) => {
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    projectId: selectedProject,
    priority: 'medium',
    dueDate: '',
    dueTime: '',
    tags: [],
    subtasks: [],
    recurring: '',
    reminder: '',
    reminderTime: ''
  });

  const [newTag, setNewTag] = useState('');
  const [newSubtask, setNewSubtask] = useState('');

  useEffect(() => {
    if (task) {
      // Editing existing task
      const dueDate = task.dueDate ? new Date(task.dueDate).toISOString().split('T')[0] : '';
      const dueTime = task.dueDate ? new Date(task.dueDate).toTimeString().slice(0, 5) : '';
      const reminderDate = task.reminder ? new Date(task.reminder).toISOString().split('T')[0] : '';
      const reminderTime = task.reminder ? new Date(task.reminder).toTimeString().slice(0, 5) : '';

      setFormData({
        title: task.title || '',
        description: task.description || '',
        projectId: task.projectId || selectedProject,
        priority: task.priority || 'medium',
        dueDate: dueDate,
        dueTime: dueTime,
        tags: task.tags || [],
        subtasks: task.subtasks || [],
        recurring: task.recurring || '',
        reminder: reminderDate,
        reminderTime: reminderTime
      });
    }
  }, [task, selectedProject]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    
    if (!formData.title.trim()) {
      alert('Please enter a task title');
      return;
    }

    // Combine date and time for due date
    let dueDate = null;
    if (formData.dueDate) {
      if (formData.dueTime) {
        dueDate = new Date(`${formData.dueDate}T${formData.dueTime}`).toISOString();
      } else {
        dueDate = new Date(`${formData.dueDate}T23:59`).toISOString();
      }
    }

    // Combine date and time for reminder
    let reminder = null;
    if (formData.reminder) {
      if (formData.reminderTime) {
        reminder = new Date(`${formData.reminder}T${formData.reminderTime}`).toISOString();
      } else {
        reminder = new Date(`${formData.reminder}T09:00`).toISOString();
      }
    }

    const taskData = {
      title: formData.title.trim(),
      description: formData.description.trim(),
      projectId: formData.projectId,
      priority: formData.priority,
      dueDate: dueDate,
      tags: formData.tags,
      subtasks: formData.subtasks,
      recurring: formData.recurring || null,
      reminder: reminder
    };

    onSave(taskData);
  };

  const addTag = () => {
    if (newTag.trim() && !formData.tags.includes(newTag.trim())) {
      setFormData(prev => ({
        ...prev,
        tags: [...prev.tags, newTag.trim()]
      }));
      setNewTag('');
    }
  };

  const removeTag = (tagToRemove) => {
    setFormData(prev => ({
      ...prev,
      tags: prev.tags.filter(tag => tag !== tagToRemove)
    }));
  };

  const addSubtask = () => {
    if (newSubtask.trim()) {
      setFormData(prev => ({
        ...prev,
        subtasks: [...prev.subtasks, {
          id: Date.now().toString(),
          text: newSubtask.trim(),
          completed: false
        }]
      }));
      setNewSubtask('');
    }
  };

  const removeSubtask = (subtaskId) => {
    setFormData(prev => ({
      ...prev,
      subtasks: prev.subtasks.filter(subtask => subtask.id !== subtaskId)
    }));
  };

  const toggleSubtask = (subtaskId) => {
    setFormData(prev => ({
      ...prev,
      subtasks: prev.subtasks.map(subtask =>
        subtask.id === subtaskId
          ? { ...subtask, completed: !subtask.completed }
          : subtask
      )
    }));
  };

  return (
    <div className="modal-overlay">
      <div className="task-form-modal">
        <div className="modal-header">
          <h2>{task ? 'Edit Task' : 'Create New Task'}</h2>
          <button className="close-btn" onClick={onCancel}>×</button>
        </div>

        <form onSubmit={handleSubmit} className="task-form">
          <div className="form-group">
            <label htmlFor="title">Task Title *</label>
            <input
              type="text"
              id="title"
              name="title"
              value={formData.title}
              onChange={handleInputChange}
              placeholder="Enter task title..."
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="description">Description</label>
            <textarea
              id="description"
              name="description"
              value={formData.description}
              onChange={handleInputChange}
              placeholder="Enter task description..."
              rows="3"
            />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="projectId">Project</label>
              <select
                id="projectId"
                name="projectId"
                value={formData.projectId}
                onChange={handleInputChange}
              >
                {projects.map(project => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="priority">Priority</label>
              <select
                id="priority"
                name="priority"
                value={formData.priority}
                onChange={handleInputChange}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="dueDate">Due Date</label>
              <input
                type="date"
                id="dueDate"
                name="dueDate"
                value={formData.dueDate}
                onChange={handleInputChange}
              />
            </div>

            <div className="form-group">
              <label htmlFor="dueTime">Due Time</label>
              <input
                type="time"
                id="dueTime"
                name="dueTime"
                value={formData.dueTime}
                onChange={handleInputChange}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="recurring">Recurring</label>
              <select
                id="recurring"
                name="recurring"
                value={formData.recurring}
                onChange={handleInputChange}
              >
                <option value="">No Recurrence</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="reminder">Reminder Date</label>
              <input
                type="date"
                id="reminder"
                name="reminder"
                value={formData.reminder}
                onChange={handleInputChange}
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="reminderTime">Reminder Time</label>
            <input
              type="time"
              id="reminderTime"
              name="reminderTime"
              value={formData.reminderTime}
              onChange={handleInputChange}
            />
          </div>

          <div className="form-group">
            <label>Tags</label>
            <div className="tags-input">
              <input
                type="text"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="Add a tag..."
                onKeyPress={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTag();
                  }
                }}
              />
              <button type="button" onClick={addTag}>Add</button>
            </div>
            {formData.tags.length > 0 && (
              <div className="tags-list">
                {formData.tags.map((tag, index) => (
                  <span key={index} className="tag">
                    #{tag}
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      className="remove-tag"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="form-group">
            <label>Subtasks</label>
            <div className="subtasks-input">
              <input
                type="text"
                value={newSubtask}
                onChange={(e) => setNewSubtask(e.target.value)}
                placeholder="Add a subtask..."
                onKeyPress={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addSubtask();
                  }
                }}
              />
              <button type="button" onClick={addSubtask}>Add</button>
            </div>
            {formData.subtasks.length > 0 && (
              <div className="subtasks-list">
                {formData.subtasks.map((subtask) => (
                  <div key={subtask.id} className="subtask-item">
                    <input
                      type="checkbox"
                      checked={subtask.completed}
                      onChange={() => toggleSubtask(subtask.id)}
                    />
                    <span className={subtask.completed ? 'completed' : ''}>
                      {subtask.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeSubtask(subtask.id)}
                      className="remove-subtask"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="form-actions">
            <button type="button" onClick={onCancel} className="cancel-btn">
              Cancel
            </button>
            <button type="submit" className="save-btn">
              {task ? 'Update Task' : 'Create Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default TaskForm;


