import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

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
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open, onCancel, anchorRef]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={popoverRef}
          initial={{ opacity: 0, y: 4, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.98 }}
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
            <button type="button" className="zen-btn zen-btn--ghost zen-btn--sm" onClick={onCancel}>
              {cancelLabel}
            </button>
            <button
              type="button"
              className="zen-btn zen-btn--danger zen-btn--sm"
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
