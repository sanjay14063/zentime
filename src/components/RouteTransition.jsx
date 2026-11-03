import React from 'react';
import { useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { duration, prefersReducedMotion, routeMotion } from '../ui/motionPresets';

/**
 * Controlled page transition — opacity crossfade only.
 * No mode="wait" (avoids blank frames). Exit is brief so the next route paints immediately.
 * Pass `(location) => <Routes location={location} />`.
 */
const RouteTransition = ({ children }) => {
  const location = useLocation();
  const reduced = prefersReducedMotion();
  const content = typeof children === 'function' ? children(location) : children;

  if (reduced) {
    return <div className="route-frame">{content}</div>;
  }

  return (
    <div className="route-transition">
      <AnimatePresence initial={false}>
        <motion.div
          key={location.pathname}
          className="route-frame"
          initial={routeMotion.initial}
          animate={routeMotion.animate}
          exit={{
            ...routeMotion.exit,
            transition: { duration: duration.instant * 0.9, ease: routeMotion.transition.ease },
          }}
          transition={routeMotion.transition}
        >
          {content}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};

export default RouteTransition;
