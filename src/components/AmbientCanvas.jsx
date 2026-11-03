import React, {
  forwardRef,
  memo,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useTheme } from '../ThemeContext';
import {
  AMBIENT_PHASES,
  getAmbientSwatch,
} from '../ui/ambientThemes';
import './AmbientCanvas.css';

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

function useDocumentVisible() {
  const [visible, setVisible] = useState(
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  );

  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  return visible;
}

function useNarrowViewport() {
  const [narrow, setNarrow] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(max-width: 768px)').matches;
  });

  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return narrow;
}

/**
 * Layered ambient atmosphere. pointer-events none.
 * Scroll progress is applied via CSS vars from useAmbientScroll (no scroll re-renders).
 * Live drift is paused when hidden, reduced-motion, or on narrow viewports.
 */
const AmbientCanvas = forwardRef(({
  themeKey = 'default',
  phase = 'default',
  intensity = 1,
  className = '',
}, ref) => {
  const theme = useTheme();
  const isDarkMode = theme?.isDarkMode !== false;
  const reducedMotion = useReducedMotion();
  const visible = useDocumentVisible();
  const narrow = useNarrowViewport();

  const swatch = useMemo(
    () => getAmbientSwatch(themeKey, { light: !isDarkMode }),
    [themeKey, isDarkMode],
  );

  const phaseMix = AMBIENT_PHASES[phase]?.mix ?? 0;
  // Live CSS keyframe drift only on capable desktop sessions.
  const live = !reducedMotion && visible && !narrow;

  const style = useMemo(() => ({
    '--ambient-a': swatch.a,
    '--ambient-b': swatch.b,
    '--ambient-c': swatch.c,
    '--ambient-veil': swatch.veil,
    '--ambient-phase': String(phaseMix),
    '--ambient-intensity': String(Math.min(1.15, Math.max(0.4, intensity))),
  }), [swatch, phaseMix, intensity]);

  return (
    <div
      ref={ref}
      className={[
        'ambient-canvas',
        live ? 'ambient-canvas--live' : 'ambient-canvas--static',
        className,
      ].filter(Boolean).join(' ')}
      style={style}
      data-theme={themeKey}
      data-phase={phase}
      aria-hidden="true"
    >
      {/* Opaque foundation prevents blank/flash through atmosphere */}
      <div className="ambient-canvas__foundation" />
      <div className="ambient-canvas__base ambient-canvas__base--near" />
      <div className="ambient-canvas__base ambient-canvas__base--far" />
      <div className="ambient-canvas__orb-track ambient-canvas__orb-track--a">
        <div className="ambient-canvas__orb ambient-canvas__orb--a" />
      </div>
      <div className="ambient-canvas__orb-track ambient-canvas__orb-track--b">
        <div className="ambient-canvas__orb ambient-canvas__orb--b" />
      </div>
      {!narrow && (
        <div className="ambient-canvas__orb-track ambient-canvas__orb-track--c">
          <div className="ambient-canvas__orb ambient-canvas__orb--c" />
        </div>
      )}
      {!narrow && !reducedMotion && <div className="ambient-canvas__beam" />}
      {!narrow && <div className="ambient-canvas__mesh" />}
      <div className="ambient-canvas__veil" />
    </div>
  );
});

AmbientCanvas.displayName = 'AmbientCanvas';

export default memo(AmbientCanvas);
