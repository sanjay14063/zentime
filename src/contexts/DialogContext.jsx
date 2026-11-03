import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import { ConfirmDialog, PromptDialog } from '../components/ZenDialog';

const DialogContext = createContext(null);

export const DialogProvider = ({ children }) => {
  const [dialog, setDialog] = useState(null);

  const closeDialog = useCallback((result) => {
    setDialog((current) => {
      current?.resolve(result);
      return null;
    });
  }, []);

  const confirm = useCallback((options = {}) => new Promise((resolve) => {
    setDialog({
      type: 'confirm',
      resolve,
      title: options.title ?? 'Confirm',
      message: options.message ?? '',
      confirmLabel: options.confirmLabel ?? 'Confirm',
      cancelLabel: options.cancelLabel ?? 'Cancel',
      confirmVariant: options.confirmVariant ?? 'danger',
    });
  }), []);

  const prompt = useCallback((options = {}) => new Promise((resolve) => {
    setDialog({
      type: 'prompt',
      resolve,
      title: options.title ?? 'Enter a value',
      message: options.message ?? '',
      label: options.label ?? '',
      defaultValue: options.defaultValue ?? '',
      placeholder: options.placeholder ?? '',
      confirmLabel: options.confirmLabel ?? 'Save',
      cancelLabel: options.cancelLabel ?? 'Cancel',
      validate: options.validate,
    });
  }), []);

  const value = useMemo(() => ({ confirm, prompt }), [confirm, prompt]);

  return (
    <DialogContext.Provider value={value}>
      {children}

      <ConfirmDialog
        open={dialog?.type === 'confirm'}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel}
        cancelLabel={dialog?.cancelLabel}
        confirmVariant={dialog?.confirmVariant}
        onCancel={() => closeDialog(false)}
        onConfirm={() => closeDialog(true)}
      />

      <PromptDialog
        open={dialog?.type === 'prompt'}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        label={dialog?.label}
        defaultValue={dialog?.defaultValue}
        placeholder={dialog?.placeholder}
        confirmLabel={dialog?.confirmLabel}
        cancelLabel={dialog?.cancelLabel}
        validate={dialog?.validate}
        onCancel={() => closeDialog(null)}
        onConfirm={(nextValue) => closeDialog(nextValue)}
      />
    </DialogContext.Provider>
  );
};

export const useDialog = () => {
  const context = useContext(DialogContext);
  if (!context) {
    throw new Error('useDialog must be used within DialogProvider');
  }
  return context;
};
