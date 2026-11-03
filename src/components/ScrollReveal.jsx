import React from 'react';
import { motion } from 'framer-motion';
import {
  sectionRevealProps,
  staggerInViewProps,
  staggerItemVariants,
} from '../ui/motionPresets';

/**
 * One-shot section entrance. Content stays interactive; animation is short and optional.
 * Use intensity="soft"|"standard"|"lift". Pass stagger to cascade direct children.
 */
const ScrollReveal = ({
  as = 'div',
  children,
  className = '',
  delay = 0,
  intensity = 'standard',
  stagger = false,
  staggerDelay = 0.05,
  itemClassName = '',
  ...rest
}) => {
  const MotionTag = motion[as] || motion.div;

  if (stagger) {
    const parent = staggerInViewProps({ stagger: staggerDelay, delayChildren: delay });
    return (
      <MotionTag className={className} {...parent} {...rest}>
        {React.Children.map(children, (child, index) => {
          if (!React.isValidElement(child)) return child;
          return (
            <motion.div
              key={child.key ?? index}
              className={itemClassName || undefined}
              variants={staggerItemVariants}
            >
              {child}
            </motion.div>
          );
        })}
      </MotionTag>
    );
  }

  const reveal = sectionRevealProps(delay, intensity);
  return (
    <MotionTag className={className} {...reveal} {...rest}>
      {children}
    </MotionTag>
  );
};

export default ScrollReveal;
