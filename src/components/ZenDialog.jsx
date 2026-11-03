import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { HiX } from 'react-icons/hi';
import { backdropMotion, modalMotion } from '../ui/motionPresets';
import './ZenDialog.css';

/**
 * Shared modal shell for confirm/prompt dialogs.
 */
export function ZenDialog({
  open,
  title,
  message,
  children,
  onClose,
  actions,
  ariaLabelledBy = 'zen-dialog-title',
}) {
  useEffect(() => {
    if (!open) return undefined;

    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="zen-overlay"
          {...backdropMotion}
          onClick={onClose}
          role="presentation"
        >
          <motion.div
            className="zen-dialog"
            {...modalMotion}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby={ariaLabelledBy}
          >
            <header className="zen-dialog__header">
              <h2 id={ariaLabelledBy} className="zen-dialog__title">{title}</h2>
              {onClose && (
                <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
                  <HiX />
                </button>
              )}
            </header>

            {message && <p className="zen-dialog__message">{message}</p>}
            {children}
            {actions && <div className="zen-dialog__actions">{actions}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmVariant = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const confirmClass = confirmVariant === 'primary'
    ? 'btn btn-primary'
    : 'btn btn-danger';

  return (
    <ZenDialog
      open={open}
      title={title}
      message={message}
      onClose={busy ? undefined : onCancel}
      actions={(
        <>
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button type="button" className={confirmClass} onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </button>
        </>
      )}
    />
  );
}

export function PromptDialog({
  open,
  title,
  message,
  label,
  defaultValue = '',
  placeholder = '',
  confirmLabel = 'Save',
  cancelLabel = 'Cancel',
  busy = false,
  validate,
  onConfirm,
  onCancel,
}) {
  const inputRef = useRef(null);
  const [value, setValue] = useState(defaultValue);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setValue(defaultValue);
    setError('');
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open, defaultValue]);

  const submit = () => {
    const trimmed = value.trim();
    const validationError = validate?.(trimmed);
    if (validationError) {
      setError(validationError);
      return;
    }
    onConfirm(trimmed);
  };

  return (
    <ZenDialog
      open={open}
      title={title}
      message={message}
      onClose={busy ? undefined : onCancel}
      actions={(
        <>
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
            {confirmLabel}
          </button>
        </>
      )}
    >
      <div className="zen-dialog__field">
        {label && <label className="zen-dialog__label" htmlFor="zen-dialog-input">{label}</label>}
        <input
          id="zen-dialog-input"
          ref={inputRef}
          type="text"
          className="zen-input"
          value={value}
          placeholder={placeholder}
          disabled={busy}
          onChange={(event) => {
            setValue(event.target.value);
            if (error) setError('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
          }}
        />
      </div>
      {error && <p className="zen-dialog__error">{error}</p>}
    </ZenDialog>
  );
}
