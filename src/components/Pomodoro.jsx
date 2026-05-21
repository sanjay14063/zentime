import React, { useEffect } from 'react';
import '../Pomodoro.css';
import { usePomodoro } from '../contexts/PomodoroContext';

const formatTime = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
};

const Pomodoro = ({ settings = {} }) => {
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
  } = usePomodoro();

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

    const hasOverrides = Object.keys(settings).length > 0;
    if (hasOverrides) {
      setSettings(mappedSettings, { syncTimeRemaining: !isRunning });
    }
  }, [settings, setSettings, isRunning]);

  const totalTime = currentSessionType === 'focus'
    ? globalSettings.focusDuration
    : currentSessionType === 'shortBreak'
      ? globalSettings.shortBreakDuration
      : globalSettings.longBreakDuration;

  const progress = totalTime > 0 ? ((totalTime - timeRemaining) / totalTime) * 100 : 0;

  const getModeLabel = () => {
    switch (currentSessionType) {
      case 'shortBreak':
        return 'Short Break';
      case 'longBreak':
        return 'Long Break';
      case 'focus':
      default:
        return 'Focus Time';
    }
  };

  const getNextLabel = () => {
    if (currentSessionType === 'focus') {
      return sessionCount > 0 && sessionCount % globalSettings.longBreakInterval === 0
        ? `Long Break (${Math.round(globalSettings.longBreakDuration / 60)}m)`
        : `Short Break (${Math.round(globalSettings.shortBreakDuration / 60)}m)`;
    }
    return `Focus Session (${Math.round(globalSettings.focusDuration / 60)}m)`;
  };

  return (
    <div className="pomodoro-container">
      <div className="mode-indicator">
        <span className={`mode-badge ${currentSessionType}`}>{getModeLabel()}</span>
        <span className="completed-count">#{sessionCount}</span>
      </div>

      <div className="timer-display">
        {formatTime(timeRemaining)}
      </div>

      <div className="progress-bar">
        <div
          className="progress-fill"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="controls">
        <button
          className={`control-btn ${isRunning ? 'pause' : 'start'}`}
          onClick={isRunning ? pauseTimer : startTimer}
          type="button"
        >
          {isRunning ? 'Pause' : 'Start'}
        </button>
        {!isRunning && timeRemaining === totalTime && (
          <button type="button" className="control-btn start" onClick={quickStartFocus}>
            Quick Start
          </button>
        )}

        <button className="control-btn reset" onClick={resetTimer}>
          Reset
        </button>

        <button className="control-btn skip" onClick={skipSession}>
          Skip
        </button>
      </div>

      <div className="timer-info">
        <div className="info-item">
          <span className="info-label">Next:</span>
          <span className="info-value">{getNextLabel()}</span>
        </div>

        <div className="info-item">
          <span className="info-label">Mode:</span>
          <span className="info-value">{isRunning ? 'Running' : 'Paused'}</span>
        </div>
      </div>
    </div>
  );
};

export default Pomodoro;

