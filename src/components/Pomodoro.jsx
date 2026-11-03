import React from 'react';
import '../Pomodoro.css';
import { usePomodoro } from '../contexts/PomodoroContext';
import { useToast } from '../contexts/ToastContext';
import { describePomodoroCycle, POMODORO_STATUS } from '../services/pomodoroTimer';

const formatTime = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
};

const RING_RADIUS = 130;
const EXECUTION_RING_RADIUS = 108;
const WORKSPACE_RING_RADIUS = 122;

function CycleDots({ dots, interval, currentFocusIndex }) {
  return (
    <ol
      className="pomodoro-cycle-dots"
      aria-label={`This cycle: focus session ${currentFocusIndex} of ${interval}`}
    >
      {dots.map((state, index) => (
        <li
          key={`${state}-${index}`}
          className={`pomodoro-cycle-dots__item pomodoro-cycle-dots__item--${state}`}
          title={state === 'complete' ? `Session ${index + 1} complete` : state === 'current' ? `Session ${index + 1} current` : `Session ${index + 1} remaining`}
        />
      ))}
    </ol>
  );
}

const Pomodoro = ({
  currentTaskTitle = null,
  compact = false,
  variant = null,
  showTaskTitle = true,
  showControls = true,
  showFooter = true,
  showModeIndicator = true,
  showSkipBreak = false,
}) => {
  const isExecution = variant === 'execution';
  const isWorkspace = variant === 'workspace';
  const {
    isRunning,
    status,
    currentSessionType,
    timeRemaining,
    sessionCount,
    settings: globalSettings,
    progress,
    startTimer,
    quickStartFocus,
    pauseTimer,
    resumeTimer,
    resetTimer,
    skipBreak,
  } = usePomodoro();
  const { show: showToast } = useToast();
  const cycle = describePomodoroCycle({
    sessionCount,
    phase: currentSessionType,
  }, globalSettings);

  const clampedProgress = Math.min(1, Math.max(0, progress || 0));
  const ringSize = compact ? 160 : isWorkspace ? 272 : isExecution ? 240 : 280;
  const ringRadius = compact ? 72 : isWorkspace ? WORKSPACE_RING_RADIUS : isExecution ? EXECUTION_RING_RADIUS : RING_RADIUS;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeOffset = ringCircumference * (1 - clampedProgress);

  const getModeLabel = () => {
    switch (currentSessionType) {
      case 'shortBreak': return 'Short break';
      case 'longBreak': return 'Long break';
      default: return 'Focus';
    }
  };

  const isBreak = currentSessionType !== 'focus';
  const progressCaption = isBreak ? 'This break' : 'This session';
  const isPausedMidSession = status === POMODORO_STATUS.PAUSED;
  const primaryLabel = isRunning
    ? 'Pause'
    : isPausedMidSession
      ? 'Resume'
      : 'Start';

  const handlePrimary = () => {
    if (isRunning) {
      pauseTimer();
      return;
    }
    if (isPausedMidSession) {
      resumeTimer();
      return;
    }
    showToast(isBreak ? 'Break started' : 'Focus started', { soundEvent: 'timer_start', duration: 1500 });
    startTimer();
  };

  return (
    <div className={`pomodoro-container${isBreak ? ' pomodoro-container--break' : ' pomodoro-container--focus'}${compact ? ' pomodoro-container--compact' : ''}${isExecution ? ' pomodoro-container--execution' : ''}${isWorkspace ? ' pomodoro-container--workspace' : ''}`}>
      {showModeIndicator && !isWorkspace && (
        <div className="mode-indicator">
          <span className={`mode-badge ${currentSessionType}`}>{getModeLabel()}</span>
          <span className="completed-count">#{sessionCount}</span>
        </div>
      )}

      {showTaskTitle && currentTaskTitle && currentSessionType === 'focus' && !isWorkspace && (
        <p className="pomodoro-task-title">{currentTaskTitle}</p>
      )}

      <div
        className="progress-ring-wrap"
        style={compact ? { width: ringSize, height: ringSize, marginBottom: 'var(--spacing-4)' } : undefined}
      >
        <svg
          className="progress-ring"
          width={ringSize}
          height={ringSize}
          viewBox={`0 0 ${ringSize} ${ringSize}`}
          aria-hidden="true"
        >
          <circle className="progress-ring__track" cx={ringSize / 2} cy={ringSize / 2} r={ringRadius} />
          <circle
            className="progress-ring__fill"
            cx={ringSize / 2}
            cy={ringSize / 2}
            r={ringRadius}
            strokeDasharray={ringCircumference}
            strokeDashoffset={strokeOffset}
          />
        </svg>
        <div className="timer-display-stack">
          <div className="timer-display" aria-live="off" aria-atomic="true">
            {formatTime(timeRemaining)}
          </div>
          {isWorkspace && (
            <p className="timer-phase-label">{getModeLabel()}</p>
          )}
        </div>
      </div>

      {isWorkspace && (
        <div className="pomodoro-cycle">
          <p className="pomodoro-cycle__caption">{progressCaption}</p>
          <p className="pomodoro-cycle__tertiary">{cycle.tertiary}</p>
          <CycleDots
            dots={cycle.dots}
            interval={cycle.interval}
            currentFocusIndex={isBreak ? cycle.nextFocusIndex : cycle.currentFocusIndex}
          />
          {showTaskTitle && currentTaskTitle && currentSessionType === 'focus' && (
            <p className="pomodoro-task-title pomodoro-task-title--workspace">{currentTaskTitle}</p>
          )}
        </div>
      )}

      {showControls && (
        <div className="controls">
          <button
            className={`control-btn ${isRunning ? 'pause' : 'start'}`}
            onClick={handlePrimary}
            type="button"
          >
            {primaryLabel}
          </button>
          {!isRunning && !isPausedMidSession && currentSessionType === 'focus' && (
            <button type="button" className="control-btn reset" onClick={() => {
              showToast('5-minute sprint', { soundEvent: 'timer_start', duration: 1500 });
              quickStartFocus(5 * 60);
            }}>
              5 min
            </button>
          )}
          {!isWorkspace && (
            <button className="control-btn reset" onClick={resetTimer} type="button">Reset</button>
          )}
          {(showSkipBreak || isWorkspace) && isBreak && (
            <button className="control-btn skip" onClick={skipBreak} type="button">
              Skip Break
            </button>
          )}
        </div>
      )}

      {showFooter && !isWorkspace && (
        <div className="timer-info">
          <span className="timer-info__item">{cycle.tertiary}</span>
          <span className="timer-info__item">
            {isRunning ? 'Running' : isPausedMidSession ? 'Paused' : 'Idle'}
          </span>
        </div>
      )}
    </div>
  );
};

export default Pomodoro;
