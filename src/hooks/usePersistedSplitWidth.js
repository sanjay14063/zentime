import { useCallback, useEffect, useRef, useState } from 'react';
import { loadUiPreferences, saveUiPreferences } from '../services/userPreferences';

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function usePersistedSplitWidth(prefKey, { defaultValue, min, max }) {
  const [width, setWidth] = useState(() => {
    const stored = Number(loadUiPreferences()[prefKey]);
    return Number.isFinite(stored) ? clamp(stored, min, max) : defaultValue;
  });
  const widthRef = useRef(width);
  widthRef.current = width;
  const draggingRef = useRef(false);

  const persist = useCallback((next) => {
    const prefs = loadUiPreferences();
    saveUiPreferences({ ...prefs, [prefKey]: next });
  }, [prefKey]);

  const beginResize = useCallback((event, { invert = false } = {}) => {
    if (event.button != null && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    draggingRef.current = true;
    const startX = event.clientX;
    const startWidth = widthRef.current;
    const handle = event.currentTarget;
    handle.classList.add('is-dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (moveEvent) => {
      const delta = moveEvent.clientX - startX;
      const next = clamp(startWidth + (invert ? -delta : delta), min, max);
      widthRef.current = next;
      setWidth(next);
    };

    const onUp = () => {
      draggingRef.current = false;
      handle.classList.remove('is-dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      persist(widthRef.current);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, [max, min, persist]);

  useEffect(() => () => {
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);

  return { width, beginResize };
}
