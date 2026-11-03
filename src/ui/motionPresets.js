/**
 * ZenTime motion conventions
 * ---------------------------
 * Durations (ms): instant 100 · fast 150 · base 200 · slow 280 · deliberate 360
 * Easing: easeOut (entrances), easeInOut (fades), easeSnappy (micro UI)
 * Prefer opacity + transform only — never animate layout (width/height/top/left).
 * No bounce / spring overshoot. Scale stays within 0.96–1.02.
 * Always gate with prefersReducedMotion() at render/use time.
 */

const readReduce = () => {
  // SSR / non-DOM: prefer static content (no entrance opacity:0 flash).
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

const readNarrow = () => {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(max-width: 768px)').matches;
};

/** Prefer calling at render time so toggles mid-session are respected. */
export function prefersReducedMotion() {
  return readReduce();
}

export function isNarrowViewport() {
  return readNarrow();
}

/** Shared easing curves — premium, no bounce. */
export const easeOut = [0.22, 1, 0.36, 1];
export const easeInOut = [0.4, 0, 0.2, 1];
export const easeSnappy = [0.25, 0.1, 0.25, 1];

/** Named duration tokens (seconds for Framer Motion). */
export const duration = {
  instant: 0.1,
  fast: 0.15,
  base: 0.2,
  slow: 0.28,
  deliberate: 0.36,
};

/** Always read reduced-motion live so mid-session OS toggles are respected. */
const dur = (ms) => (prefersReducedMotion() ? 0 : ms / 1000);

export const fadeTransition = {
  duration: dur(150),
  ease: easeSnappy,
};

export const pageTransition = {
  duration: dur(180),
  ease: easeOut,
};

export const sectionTransition = {
  duration: dur(260),
  ease: easeOut,
};

/** Backdrop dim — slightly faster than the panel it frames. */
export const backdropMotion = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: dur(140), ease: easeInOut },
};

/** Modal / dialog panel — soft rise desktop; sheet rise on narrow viewports. */
export const modalMotion = {
  get initial() {
    const reduced = prefersReducedMotion();
    if (reduced) return false;
    const narrow = isNarrowViewport();
    return { opacity: 0, y: narrow ? 28 : 8, scale: narrow ? 1 : 0.985 };
  },
  get animate() {
    return { opacity: 1, y: 0, scale: 1 };
  },
  get exit() {
    if (prefersReducedMotion()) return undefined;
    const narrow = isNarrowViewport();
    return { opacity: 0, y: narrow ? 16 : 5, scale: narrow ? 1 : 0.99 };
  },
  get transition() {
    return { duration: prefersReducedMotion() ? 0 : 0.2, ease: easeOut };
  },
};

/** Legacy alias used by overlays that fade only. */
export const overlayFade = backdropMotion;

/** Popover / menu — anchored open (scale from top). */
export const popoverMotion = {
  get initial() {
    if (prefersReducedMotion()) return false;
    return { opacity: 0, y: -4, scale: 0.985 };
  },
  animate: { opacity: 1, y: 0, scale: 1 },
  get exit() {
    if (prefersReducedMotion()) return undefined;
    return { opacity: 0, y: -2, scale: 0.99 };
  },
  get transition() {
    return { duration: prefersReducedMotion() ? 0 : 0.15, ease: easeOut };
  },
};

/** Toast / ephemeral feedback — slide from below. */
export const toastMotion = {
  get initial() {
    if (prefersReducedMotion()) return false;
    return { opacity: 0, y: 8, scale: 0.985 };
  },
  animate: { opacity: 1, y: 0, scale: 1 },
  get exit() {
    if (prefersReducedMotion()) return undefined;
    return { opacity: 0, y: -4, scale: 0.99 };
  },
  get transition() {
    return { duration: prefersReducedMotion() ? 0 : 0.16, ease: easeOut };
  },
};

/** Soft entrance for route-level page shells. Opacity-first — no layout thrash. */
export const pageEnter = {
  get initial() {
    if (prefersReducedMotion()) return false;
    return { opacity: 0, y: isNarrowViewport() ? 2 : 4 };
  },
  animate: { opacity: 1, y: 0 },
  get exit() {
    if (prefersReducedMotion()) return undefined;
    return { opacity: 0 };
  },
  get transition() {
    return {
      duration: prefersReducedMotion() ? 0 : (isNarrowViewport() ? 0.12 : 0.16),
      ease: easeOut,
    };
  },
};

/**
 * Route wrapper — short crossfade with a whisper of vertical settle.
 * Keep travel tiny so navigation feels instant and never delays content.
 */
export const routeMotion = {
  get initial() {
    if (prefersReducedMotion()) return false;
    return { opacity: 0, y: 3 };
  },
  animate: { opacity: 1, y: 0 },
  get exit() {
    // Opacity-only exit — overlapping route frames must not shift layout.
    if (prefersReducedMotion()) return undefined;
    return { opacity: 0 };
  },
  get transition() {
    return {
      duration: prefersReducedMotion() ? 0 : 0.14,
      ease: easeOut,
    };
  },
};

/** Stagger-friendly settle for list rows and forecast items. */
export const listSettle = {
  get initial() {
    return prefersReducedMotion() ? false : { opacity: 0, y: 6 };
  },
  animate: { opacity: 1, y: 0 },
  get transition() {
    return fadeTransition;
  },
};

/** Newly created / inserted item — slightly stronger than list settle. */
export const itemEnter = {
  get initial() {
    return prefersReducedMotion() ? false : { opacity: 0, y: 8, scale: 0.99 };
  },
  animate: { opacity: 1, y: 0, scale: 1 },
  get transition() {
    return { duration: dur(220), ease: easeOut };
  },
};

/** Variant map for parent stagger containers (always objects). */
export const listSettleVariants = {
  get initial() {
    const reduced = prefersReducedMotion();
    return { opacity: reduced ? 1 : 0, y: reduced ? 0 : 6 };
  },
  animate: { opacity: 1, y: 0 },
};

export const staggerContainer = {
  initial: 'initial',
  animate: 'animate',
  get variants() {
    const reduced = prefersReducedMotion();
    return {
      initial: {},
      animate: {
        transition: {
          staggerChildren: reduced ? 0 : 0.045,
          delayChildren: reduced ? 0 : 0.02,
        },
      },
    };
  },
};

/** In-view stagger parent — use with staggerItemVariants on children. */
export function staggerInViewProps({ stagger = 0.05, delayChildren = 0.02 } = {}) {
  const reduced = prefersReducedMotion();
  return {
    initial: 'hidden',
    whileInView: 'show',
    viewport: { once: true, amount: 0.12, margin: '0px 0px -8% 0px' },
    variants: {
      hidden: {},
      show: {
        transition: {
          staggerChildren: reduced ? 0 : stagger,
          delayChildren: reduced ? 0 : delayChildren,
        },
      },
    },
  };
}

export const staggerItemVariants = {
  hidden: { opacity: prefersReducedMotion() ? 1 : 0, y: prefersReducedMotion() ? 0 : 8 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: prefersReducedMotion() ? 0 : 0.2, ease: easeOut },
  },
};

/**
 * Scroll-triggered section reveal (use with whileInView).
 * Short, once-only, never blocks interaction.
 * @param {number} delay
 * @param {'soft'|'standard'|'lift'} [intensity]
 */
export function sectionRevealProps(delay = 0, intensity = 'standard') {
  const reduced = prefersReducedMotion();
  const narrow = isNarrowViewport();
  const travel = intensity === 'soft' ? (narrow ? 4 : 6)
    : intensity === 'lift' ? (narrow ? 8 : 12)
      : (narrow ? 5 : 8);
  const durationMs = intensity === 'soft' ? (narrow ? 0.15 : 0.18)
    : intensity === 'lift' ? (narrow ? 0.2 : 0.26)
      : (narrow ? 0.16 : 0.22);

  return {
    initial: reduced ? false : { opacity: 0, y: travel },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, amount: narrow ? 0.1 : 0.14, margin: '0px 0px -5% 0px' },
    transition: {
      duration: reduced ? 0 : durationMs,
      ease: easeOut,
      delay: reduced ? 0 : Math.min(narrow ? 0.03 : 0.06, delay),
    },
  };
}

/** Completion / success affirmation — single soft pulse, not looping bounce. */
export const successPulse = {
  get initial() {
    return prefersReducedMotion() ? false : { scale: 0.97, opacity: 0.75 };
  },
  animate: { scale: 1, opacity: 1 },
  get transition() {
    return { duration: dur(260), ease: easeOut };
  },
};

/** Gentle pulse for an active focus / primary CTA emphasis. */
export const focusPulse = {
  get animate() {
    return prefersReducedMotion()
      ? { opacity: 1 }
      : { opacity: [1, 0.92, 1], transition: { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } };
  },
};

/** Soft press feedback for Framer-driven controls (optional). */
export const pressMotion = {
  get whileTap() {
    return prefersReducedMotion() ? undefined : { scale: 0.98 };
  },
  get transition() {
    return { duration: dur(100), ease: easeSnappy };
  },
};
