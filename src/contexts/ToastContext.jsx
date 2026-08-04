import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { playSound, SOUND_EVENTS } from '../services/soundEngine';

const ToastContext = createContext(null);

export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((message, options = {}) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const duration = options.duration ?? 2800;

    if (options.sound !== false) {
      playSound(options.soundEvent || SOUND_EVENTS.SUCCESS, {
        enabled: true,
        volume: 0.35,
        theme: 'mild',
      });
    }

    setToasts((prev) => [
      ...prev.slice(-4),
      {
        id,
        message,
        type: options.type || 'success',
        action: options.action || null,
      },
    ]);

    window.setTimeout(() => dismiss(id), duration);
    return id;
  }, [dismiss]);

  const value = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="zen-toast-stack" aria-live="polite">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className={`zen-toast zen-toast--${toast.type}`}
            >
              <span>{toast.message}</span>
              {toast.action && (
                <button
                  type="button"
                  className="zen-toast__action"
                  onClick={() => {
                    toast.action.onClick?.();
                    dismiss(toast.id);
                  }}
                >
                  {toast.action.label || 'Undo'}
                </button>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
};
