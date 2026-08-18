import React from 'react';
import {
  EXECUTION_INTENSITY_LEVELS,
  EXECUTION_INTENSITY_UI,
  normalizeExecutionIntensity,
} from '../execution/config/executionIntensityProfiles.js';
import './ExecutionIntensitySelector.css';

/**
 * Compact three-option execution intensity selector.
 *
 * @param {{
 *   value?: string,
 *   onChange: (level: string) => void,
 *   className?: string,
 *   id?: string,
 * }} props
 */
export default function ExecutionIntensitySelector({
  value,
  onChange,
  className = '',
  id = 'execution-intensity',
}) {
  const active = normalizeExecutionIntensity(value);

  return (
    <div
      id={id}
      className={`execution-intensity-selector ${className}`.trim()}
      role="radiogroup"
      aria-label="Execution intensity"
    >
      {EXECUTION_INTENSITY_LEVELS.map((level) => {
        const ui = EXECUTION_INTENSITY_UI[level];
        const selected = active === level;

        return (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={selected}
            className={`execution-intensity-selector__option ${selected ? 'execution-intensity-selector__option--active' : ''}`}
            onClick={() => {
              if (level !== active) onChange(level);
            }}
          >
            <span className="execution-intensity-selector__name">{ui.title}</span>
            <span
              className="execution-intensity-selector__indicator"
              aria-hidden="true"
            />
            <p className="execution-intensity-selector__desc">{ui.subtitle}</p>
          </button>
        );
      })}
    </div>
  );
}
