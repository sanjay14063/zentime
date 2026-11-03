import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { HiX } from 'react-icons/hi';
import { backdropMotion, modalMotion } from '../ui/motionPresets';
import './ProjectForm.css';

const ProjectForm = ({ project, onSave, onCancel }) => {
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    color: '#6a82fb',
  });
  const [error, setError] = useState('');

  const colorOptions = [
    '#6a82fb', '#8d70fe', '#4CAF50', '#FF9800', '#E91E63',
    '#9C27B0', '#607D8B', '#795548', '#FF5722', '#00BCD4',
  ];

  useEffect(() => {
    if (project) {
      setFormData({
        name: project.name || '',
        description: project.description || '',
        color: project.color || '#6a82fb',
      });
    }
  }, [project]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
    if (error) setError('');
  };

  const handleSubmit = (e) => {
    e.preventDefault();

    if (!formData.name.trim()) {
      setError('Please enter a project name');
      return;
    }

    onSave({
      name: formData.name.trim(),
      description: formData.description.trim(),
      color: formData.color,
    });
  };

  return (
    <AnimatePresence>
      <motion.div
        {...backdropMotion}
        onClick={onCancel}
        className="zen-overlay"
        style={{ zIndex: 1000 }}
      >
        <motion.div
          {...modalMotion}
          onClick={(e) => e.stopPropagation()}
          className="zen-dialog"
          style={{ width: 'min(100%, 500px)', maxWidth: '500px' }}
        >
          <header className="zen-dialog__header">
            <h2 className="zen-dialog__title">{project ? 'Edit Project' : 'Create New Project'}</h2>
            <button type="button" onClick={onCancel} className="btn-icon" aria-label="Close">
              <HiX />
            </button>
          </header>

          <form onSubmit={handleSubmit} className="zen-form">
            {error && <p className="zen-dialog__error">{error}</p>}

            <label className="zen-label" htmlFor="name">Project Name *</label>
            <input
              type="text"
              id="name"
              name="name"
              value={formData.name}
              onChange={handleInputChange}
              placeholder="Enter project name..."
              className="zen-input"
              required
            />

            <label className="zen-label" htmlFor="description">Description</label>
            <textarea
              id="description"
              name="description"
              value={formData.description}
              onChange={handleInputChange}
              placeholder="Enter project description..."
              rows="3"
              className="zen-input"
            />

            <label className="zen-label">Project Color</label>
            <div className="project-form__colors">
              {colorOptions.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`project-form__color${formData.color === color ? ' is-selected' : ''}`}
                  style={{ backgroundColor: color }}
                  onClick={() => setFormData((prev) => ({ ...prev, color }))}
                  aria-label={`Select color ${color}`}
                />
              ))}
            </div>

            <div className="zen-dialog__actions">
              <button type="button" onClick={onCancel} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                {project ? 'Update Project' : 'Create Project'}
              </button>
            </div>
          </form>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default ProjectForm;
