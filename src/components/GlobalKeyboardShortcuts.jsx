import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  isTypingContext,
  isQuestionMarkShortcut,
  ZENTIME_EVENTS,
} from '../keyboard/shortcuts';

/**
 * Global shortcuts (logged-in shell). Skips when focus is in form fields.
 */
export default function GlobalKeyboardShortcuts() {
  const navigate = useNavigate();

  useEffect(() => {
    const onKeyDown = (e) => {
      if (isTypingContext(e.target)) return;
      if (e.repeat) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (isQuestionMarkShortcut(e)) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent(ZENTIME_EVENTS.OPEN_DECISION));
        return;
      }

      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 't') {
        e.preventDefault();
        navigate('/tasks', { state: { openTaskForm: true } });
        return;
      }
      if (k === 'p') {
        e.preventDefault();
        navigate('/pomodoro');
        return;
      }
      if (k === 's') {
        e.preventDefault();
        navigate('/timetable');
        return;
      }
      if (k === '/') {
        e.preventDefault();
        navigate('/search');
        return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  return null;
}
