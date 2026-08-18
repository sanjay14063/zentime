import React, { useEffect, useRef } from 'react';
import '../Pomodoro.css';
import { usePomodoro } from '../contexts/PomodoroContext';
import { useToast } from '../contexts/ToastContext';

const formatTime = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
};

const RING_RADIUS = 130;
const EXECUTION_RING_RADIUS = 108;
const WORKSPACE_RING_RADIUS = 122;

const Pomodoro = ({
  settings = {},
  currentTaskTitle = null,
  compact = false,
  variant = null,
  showTaskTitle = true,
  showControls = true,
  showFooter = true,
  showModeIndicator = true,
}) => {
  const isExecution = variant === 'execution';
  const isWorkspace = variant === 'workspace';
  const {
    isRunning,
    currentSessionType,
    timeRemaining,
    sessionCount,
    settings: globalSettings,
    startTimer,
    quickStartFocus,
    pauseTimer,
    resetTimer,
    skipSession,
    setSettings,
    lastCompletedSession,
  } = usePomodoro();
  const { show: showToast } = useToast();
  const lastToastRef = useRef(null);

  useEffect(() => {
    if (!settings) return;
    const mappedSettings = {
      focusDuration: (settings.workDuration || settings.focusDuration || 25) * 60,
      shortBreakDuration: (settings.shortBreakDuration || 5) * 60,
      longBreakDuration: (settings.longBreakDuration || 15) * 60,
      longBreakInterval: settings.longBreakInterval || 4,
      autoStartBreaks: settings.autoStartBreaks ?? false,
      autoStartPomodoros: settings.autoStartPomodoros ?? false,
      soundEnabled: settings.soundEnabled ?? true,
    };
    if (Object.keys(settings).length > 0) {
      setSettings(mappedSettings, {
        syncTimeRemaining: !isRunning && currentSessionType === 'focus',
      });
    }
  }, [settings, setSettings, isRunning, currentSessionType]);

  useEffect(() => {
    if (!lastCompletedSession?.completedAt || lastToastRef.current === lastCompletedSession.completedAt) return;
    lastToastRef.current = lastCompletedSession.completedAt;
    if (lastCompletedSession.skipped) {
      showToast('Session skipped', { sound: false, duration: 1600 });
    } else if (lastCompletedSession.sessionType === 'focus') {
      showToast('Focus complete', { sound: true, duration: 2200 });
    } else {
      showToast('Break complete', { sound: false, duration: 1800 });
    }
  }, [lastCompletedSession, showToast]);

  const totalTime = currentSessionType === 'focus'
    ? globalSettings.focusDuration
    : currentSessionType === 'shortBreak'
      ? globalSettings.shortBreakDuration
      : globalSettings.longBreakDuration;

  const progress = totalTime > 0 ? ((totalTime - timeRemaining) / totalTime) : 0;
  const ringSize = compact ? 160 : isWorkspace ? 272 : isExecution ? 240 : 280;
  const ringRadius = compact ? 72 : isWorkspace ? WORKSPACE_RING_RADIUS : isExecution ? EXECUTION_RING_RADIUS : RING_RADIUS;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeOffset = ringCircumference * (1 - progress);

  const getModeLabel = () => {
    switch (currentSessionType) {
      case 'shortBreak': return 'Short break';
      case 'longBreak': return 'Long break';
      default: return 'Focus';
    }
  };

  const getNextLabel = () => {
    if (currentSessionType === 'focus') {
      return sessionCount > 0 && sessionCount % globalSettings.longBreakInterval === 0
        ? `Long break · ${Math.round(globalSettings.longBreakDuration / 60)}m`
        : `Short break · ${Math.round(globalSettings.shortBreakDuration / 60)}m`;
    }
    return `Focus · ${Math.round(globalSettings.focusDuration / 60)}m`;
  };

  const isBreak = currentSessionType !== 'focus';

  return (
    <div className={`pomodoro-container${isBreak ? ' pomodoro-container--break' : ' pomodoro-container--focus'}${compact ? ' pomodoro-container--compact' : ''}${isExecution ? ' pomodoro-container--execution' : ''}${isWorkspace ? ' pomodoro-container--workspace' : ''}`}>
      {showModeIndicator && (
        <div className="mode-indicator">
          <span className={`mode-badge ${currentSessionType}`}>{getModeLabel()}</span>
          <span className="completed-count">#{sessionCount}</span>
        </div>
      )}

      {showTaskTitle && currentTaskTitle && currentSessionType === 'focus' && (
        <p className="pomodoro-task-title">{currentTaskTitle}</p>
      )}

      <div
        className="progress-ring-wrap"
        style={compact ? { width: ringSize, height: ringSize, marginBottom: 'var(--spacing-4)' } : undefined}
      >
        <svg className="progress-ring" width={ringSize} height={ringSize} viewBox={`0 0 ${ringSize} ${ringSize}`}>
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
        <div className="timer-display" style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}>
          {formatTime(timeRemaining)}
        </div>
      </div>

      {showControls && (
        <div className="controls">
          <button
            className={`control-btn ${isRunning ? 'pause' : 'start'}`}
            onClick={isRunning ? pauseTimer : () => {
              showToast('Focus started', { soundEvent: 'timer_start', duration: 1500 });
              startTimer();
            }}
            type="button"
          >
            {isRunning ? 'Pause' : 'Start'}
          </button>
          {!isRunning && timeRemaining === totalTime && currentSessionType === 'focus' && (
            <button type="button" className="control-btn reset" onClick={() => {
              showToast('5-minute sprint', { soundEvent: 'timer_start', duration: 1500 });
              quickStartFocus(5 * 60);
            }}>
              5 min
            </button>
          )}
          <button className="control-btn reset" onClick={resetTimer} type="button">Reset</button>
          <button className="control-btn skip" onClick={skipSession} type="button">Skip</button>
        </div>
      )}

      {showFooter && (
        <div className="timer-info">
          <span className="timer-info__item">Next: {getNextLabel()}</span>
          <span className="timer-info__item">{isRunning ? 'Running' : 'Paused'}</span>
        </div>
      )}
    </div>
  );
};

export default Pomodoro;
