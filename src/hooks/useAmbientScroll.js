import { useEffect, useState } from 'react';

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function writeScrollVars(targets, value) {
  const next = String(value);
  targets.forEach((el) => {
    if (!el) return;
    el.style.setProperty('--ambient-scroll', next);
    el.style.setProperty('--page-scroll', next);
  });
}

/**
 * Maps a scroll container to CSS vars (--ambient-scroll / --page-scroll) on target nodes.
 * Avoids React re-renders on every scroll tick — GPU transforms read the vars directly.
 */
export function useAmbientScroll(scrollRef, {
  enabled = true,
  canvasRef = null,
} = {}) {
  useEffect(() => {
    const el = scrollRef?.current;
    if (!el) return undefined;

    const resolveTargets = () => ([
      el,
      typeof document !== 'undefined' ? document.documentElement : null,
      canvasRef?.current || null,
    ].filter(Boolean));

    if (!enabled || prefersReducedMotion()) {
      writeScrollVars(resolveTargets(), 0);
      return undefined;
    }

    let raf = 0;
    let last = -1;

    const measure = () => {
      raf = 0;
      const max = el.scrollHeight - el.clientHeight;
      const next = max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0;
      // Quantize to ~0.5% steps to cut style thrash while staying smooth.
      const quantized = Math.round(next * 200) / 200;
      if (Math.abs(quantized - last) < 0.001) return;
      last = quantized;
      writeScrollVars(resolveTargets(), quantized);
    };

    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(measure);
    };

    measure();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [scrollRef, enabled, canvasRef]);
}

/**
 * Watches `[data-ambient-section]` inside a root and returns the most visible section id.
 */
export function useAmbientSection(rootRef, { enabled = true, observeKey = '' } = {}) {
  const [phase, setPhase] = useState('default');

  useEffect(() => {
    if (!enabled || prefersReducedMotion()) {
      setPhase('default');
      return undefined;
    }

    const root = rootRef?.current;
    if (!root || typeof IntersectionObserver === 'undefined') return undefined;

    let observer;
    let cancelled = false;
    const ratios = new Map();

    const connect = () => {
      if (cancelled) return false;
      const nodes = root.querySelectorAll('[data-ambient-section]');
      if (!nodes.length) return false;

      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            const id = entry.target.getAttribute('data-ambient-section');
            if (!id) return;
            ratios.set(id, entry.isIntersecting ? entry.intersectionRatio : 0);
          });
          let best = 'default';
          let bestRatio = 0;
          ratios.forEach((ratio, id) => {
            if (ratio > bestRatio) {
              bestRatio = ratio;
              best = id;
            }
          });
          if (bestRatio > 0.12) {
            setPhase((prev) => (prev === best ? prev : best));
          }
        },
        {
          root,
          threshold: [0.12, 0.28, 0.45, 0.6],
          rootMargin: '-12% 0px -28% 0px',
        },
      );

      nodes.forEach((node) => observer.observe(node));
      return true;
    };

    // Lazy routes mount after paint — retry briefly until sections exist.
    let attempts = 0;
    let retryId = 0;
    const tryConnect = () => {
      if (connect()) return;
      attempts += 1;
      if (attempts < 12) {
        retryId = window.setTimeout(tryConnect, 50);
      }
    };
    tryConnect();

    return () => {
      cancelled = true;
      if (retryId) window.clearTimeout(retryId);
      observer?.disconnect();
    };
  }, [rootRef, enabled, observeKey]);

  return phase;
}
