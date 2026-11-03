import React from 'react';
import {
  getProjectAccentStyle,
  resolveProjectColor,
} from '../services/projectColor';
import './ProjectColorIndicator.css';

export function ProjectColorDot({ color, className = '', size = 'sm' }) {
  const normalized = resolveProjectColor({ color });
  if (!normalized) return null;

  return (
    <span
      className={`project-color-dot${size === 'md' ? ' project-color-dot--md' : ''}${className ? ` ${className}` : ''}`}
      style={getProjectAccentStyle(normalized)}
      aria-hidden="true"
    />
  );
}

export function ProjectIconBadge({ project, size = 'md', className = '' }) {
  const color = resolveProjectColor(project);
  const icon = project?.icon;

  if (!color && !icon) return null;

  return (
    <span
      className={`project-icon-badge${size === 'lg' ? ' project-icon-badge--lg' : ''}${className ? ` ${className}` : ''}`}
      style={color ? getProjectAccentStyle(color) : undefined}
      aria-hidden={Boolean(icon)}
    >
      {icon || <ProjectColorDot color={color} size="md" />}
    </span>
  );
}

export function ProjectColorLabel({ project, label, className = '' }) {
  const text = label ?? project?.name;
  const color = resolveProjectColor(project);
  if (!text) return null;

  return (
    <span
      className={`project-color-label${className ? ` ${className}` : ''}`}
      style={color ? getProjectAccentStyle(color) : undefined}
    >
      {color && <ProjectColorDot color={color} />}
      <span className="project-color-label__text">{text}</span>
    </span>
  );
}

export function ProjectHeaderAccent({ project, children, className = '' }) {
  const color = resolveProjectColor(project);
  if (!color) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div
      className={`project-header-accent${className ? ` ${className}` : ''}`}
      style={getProjectAccentStyle(color)}
    >
      <span className="project-header-accent__bar" aria-hidden="true" />
      <div className="project-header-accent__content">{children}</div>
    </div>
  );
}

export function ProjectNavIndicator({ project }) {
  const color = resolveProjectColor(project);
  if (!color && !project?.icon) return null;

  if (project?.icon) {
    return (
      <span
        className="project-nav-indicator"
        style={color ? getProjectAccentStyle(color) : undefined}
        aria-hidden="true"
      >
        {project.icon}
      </span>
    );
  }

  return (
    <span
      className="project-nav-indicator project-nav-indicator--dot"
      style={getProjectAccentStyle(color)}
      aria-hidden="true"
    />
  );
}
