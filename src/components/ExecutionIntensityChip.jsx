import React from 'react';
import { Link } from 'react-router-dom';
import { HiLightningBolt } from 'react-icons/hi';
import { EXECUTION_INTENSITY_UI } from '../execution/config/executionIntensityProfiles.js';
import { useExecutionIntensity } from '../hooks/useExecutionIntensity';
import './ExecutionIntensityChip.css';

const SETTINGS_SCHEDULING_PATH = '/settings?tab=scheduling';

/**
 * Compact pill showing the active execution intensity. Links to scheduling settings.
 *
 * @param {{ className?: string }} props
 */
export default function ExecutionIntensityChip({ className = '' }) {
  const intensity = useExecutionIntensity();
  const ui = EXECUTION_INTENSITY_UI[intensity];

  return (
    <Link
      to={SETTINGS_SCHEDULING_PATH}
      className={`execution-intensity-chip ${className}`.trim()}
      title={`${ui.title} mode — click to change in Settings`}
      aria-label={`Execution intensity: ${ui.title}. Open scheduling settings to change.`}
    >
      <HiLightningBolt className="execution-intensity-chip__icon" aria-hidden="true" />
      <span className="execution-intensity-chip__label">Mode</span>
      <span className="execution-intensity-chip__value">{ui.title}</span>
    </Link>
  );
}
