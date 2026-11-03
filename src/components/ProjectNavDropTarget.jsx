import React from 'react';
import { useDroppable } from '@dnd-kit/core';

const ProjectNavDropTarget = ({
  dropId,
  disabled = false,
  className = '',
  style,
  onClick,
  title,
  children,
}) => {
  const { setNodeRef, isOver } = useDroppable({
    id: dropId,
    disabled,
    data: { type: 'project' },
  });

  return (
    <button
      ref={setNodeRef}
      type="button"
      className={`${className}${isOver && !disabled ? ' zen-project-nav__item--drop-over' : ''}`}
      style={style}
      onClick={onClick}
      title={title}
    >
      {children}
    </button>
  );
};

export default ProjectNavDropTarget;
