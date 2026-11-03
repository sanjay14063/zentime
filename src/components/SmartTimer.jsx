import React, { useState, useEffect, useRef } from 'react';
import { currentAuthUid, readUserScopedItem, writeUserScopedItem } from '../services/authSession';

const FOCUS_DURATIONS = {
  low: 20 * 60,   // 20 minutes
  medium: 25 * 60, // 25 minutes
  high: 30 * 60,  // 30 minutes
};

const BREAK_DURATIONS = {
  low: 5 * 60,    // 5 minutes
  medium: 5 * 60,   // 5 minutes
  high: 10 * 60,  // 10 minutes
};

const SmartTimer = ({ effortLevel, onCompleteFocus }) => {
  const [timerType, setTimerType] = useState('focus'); // 'focus' or 'break'
  const [timeLeft, setTimeLeft] = useState(FOCUS_DURATIONS[effortLevel] || FOCUS_DURATIONS.medium);
  const [isRunning, setIsRunning] = useState(false);
  const [intervalsCompleted, setIntervalsCompleted] = useState(0); // For tracking long breaks

  const timerRef = useRef(null);
  const initialFocusDuration = useRef(FOCUS_DURATIONS[effortLevel] || FOCUS_DURATIONS.medium);
  const initialBreakDuration = useRef(BREAK_DURATIONS[effortLevel] || BREAK_DURATIONS.medium);

  useEffect(() => {
    const uid = currentAuthUid();
    if (!uid) return undefined;
    try {
      const raw = readUserScopedItem('smartTimerState', uid);
      if (!raw) return undefined;
      const savedState = JSON.parse(raw);
      if (savedState.effortLevel === effortLevel) {
        setTimerType(savedState.timerType);
        setTimeLeft(savedState.timeLeft);
        setIsRunning(savedState.isRunning);
        setIntervalsCompleted(savedState.intervalsCompleted);
        initialFocusDuration.current = savedState.initialFocusDuration;
        initialBreakDuration.current = savedState.initialBreakDuration;
      } else {
        resetTimer();
      }
    } catch {
      // ignore corrupt storage
    }
  }, [effortLevel]);

  useEffect(() => {
    const uid = currentAuthUid();
    if (!uid) return;
    writeUserScopedItem('smartTimerState', JSON.stringify({
      timerType,
      timeLeft,
      isRunning,
      intervalsCompleted,
      effortLevel,
      initialFocusDuration: initialFocusDuration.current,
      initialBreakDuration: initialBreakDuration.current,
    }), uid);
  }, [timerType, timeLeft, isRunning, intervalsCompleted, effortLevel]);

  // Timer countdown logic
  useEffect(() => {
    if (isRunning && timeLeft > 0) {
      timerRef.current = setInterval(() => {
        setTimeLeft(prevTime => prevTime - 1);
      }, 1000);
    } else if (timeLeft === 0) {
      // Timer finished
      clearInterval(timerRef.current);
      if (timerType === 'focus') {
        setIntervalsCompleted(prev => prev + 1);
        setTimerType('break');
        setTimeLeft(initialBreakDuration.current); // Start break
      } else {
        // Break finished, go back to focus or notify completion
        setTimerType('focus');
        setTimeLeft(initialFocusDuration.current); // Start next focus session
        onCompleteFocus(); // Notify parent of focus completion
      }
    }

    return () => clearInterval(timerRef.current);
  }, [timeLeft, isRunning, timerType, initialBreakDuration, initialFocusDuration, onCompleteFocus]);

  const startTimer = () => setIsRunning(true);
  const pauseTimer = () => setIsRunning(false);

  const resetTimer = () => {
    clearInterval(timerRef.current);
    setTimerType('focus');
    setTimeLeft(initialFocusDuration.current);
    setIsRunning(false);
    setIntervalsCompleted(0);
  };

  const toggleTimerType = () => {
    clearInterval(timerRef.current);
    if (timerType === 'focus') {
      setTimerType('break');
      setTimeLeft(initialBreakDuration.current);
    } else {
      setTimerType('focus');
      setTimeLeft(initialFocusDuration.current);
    }
    setIsRunning(false);
  };

  const formatTime = (seconds) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes.toString().padStart(2, '0')}:${remainingSeconds.toString().padStart(2, '0')}`;
  };

  return (
    <div className="smart-timer-container flex flex-col items-center justify-center p-6 rounded-lg bg-gray-50 dark:bg-gray-700 shadow-inner">
      <h3 className="text-xl font-semibold mb-4 text-gray-800 dark:text-gray-100">
        {timerType === 'focus' ? 'Focus Time' : 'Break Time'}
      </h3>
      <div className="timer-display text-6xl font-mono text-blue-600 dark:text-blue-400 mb-6">
        {formatTime(timeLeft)}
      </div>
      <div className="timer-controls flex space-x-4 mb-4">
        <button
          onClick={isRunning ? pauseTimer : startTimer}
          className="px-6 py-3 rounded-full text-white font-medium bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
        >
          {isRunning ? 'Pause' : 'Start'}
        </button>
        <button
          onClick={resetTimer}
          className="px-6 py-3 rounded-full text-gray-700 dark:text-gray-300 bg-gray-200 hover:bg-gray-300 dark:bg-gray-600 dark:hover:bg-gray-500 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-gray-400"
        >
          Reset
        </button>
      </div>
      <button
        onClick={toggleTimerType}
        className="text-sm text-blue-500 hover:underline dark:text-blue-400"
      >
        Switch to {timerType === 'focus' ? 'Break' : 'Focus'} Manually
      </button>
      {intervalsCompleted > 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
          Focus sessions completed: {intervalsCompleted}
        </p>
      )}
    </div>
  );
};

export default SmartTimer;

