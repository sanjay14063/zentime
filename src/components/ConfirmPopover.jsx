import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { popoverMotion } from '../ui/motionPresets';

const ConfirmPopover = ({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  anchorRef,
  busy = false,
}) => {
  const popoverRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    const onClick = (e) => {
      if (
        popoverRef.current?.contains(e.target) ||
        anchorRef?.current?.contains(e.target)
      ) {
        return;
      }
      onCancel();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('touchstart', onClick, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('touchstart', onClick);
    };
  }, [open, onCancel, anchorRef]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={popoverRef}
          {...popoverMotion}
          className="zen-confirm-popover"
          role="dialog"
          aria-labelledby="confirm-popover-title"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            right: 0,
            zIndex: 200,
          }}
        >
          <p id="confirm-popover-title" className="zen-confirm-popover__title">
            {title}
          </p>
          {message && <p className="zen-confirm-popover__message">{message}</p>}
          <div className="zen-confirm-popover__actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
              {cancelLabel}
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={onConfirm}
              disabled={busy}
            >
              {confirmLabel}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default ConfirmPopover;
