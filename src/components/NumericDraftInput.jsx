import React, { useEffect, useState } from 'react';
import {
  commitIntegerDraft,
  isAllowedNumericDraft,
  toNumericDraftValue,
} from '../services/numericDraft';

/**
 * Controlled numeric field that can be temporarily empty.
 * Validation happens on blur/commit, not by forcing 0 on every keystroke.
 */
export function NumericDraftInput({
  value,
  min,
  max,
  className,
  id,
  disabled,
  'aria-label': ariaLabel,
  onCommit,
  onDraftChange,
  restoreOnEmpty = true,
  ...rest
}) {
  const committed = toNumericDraftValue(value);
  const [draft, setDraft] = useState(committed);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(toNumericDraftValue(value));
    }
  }, [value, focused]);

  const emitDraft = (next) => {
    setDraft(next);
    onDraftChange?.(next);
  };

  return (
    <input
      {...rest}
      id={id}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      className={className}
      disabled={disabled}
      aria-label={ariaLabel}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(event) => {
        const next = event.target.value;
        if (!isAllowedNumericDraft(next)) return;
        emitDraft(next);
      }}
      onBlur={() => {
        setFocused(false);
        const result = commitIntegerDraft(draft, {
          min,
          max,
          restoreValue: restoreOnEmpty ? value : undefined,
        });
        if (result.ok) {
          setDraft(String(result.value));
          onCommit?.(result.value);
          return;
        }
        if (result.empty && !restoreOnEmpty) {
          onCommit?.(null);
        }
      }}
    />
  );
}
