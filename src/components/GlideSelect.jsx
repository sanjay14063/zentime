import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { HiChevronDown, HiCheck } from 'react-icons/hi';
import { prefersReducedMotion } from '../ui/motionPresets';
import './GlideSelect.css';

const SIZE_CLASS = {
  sm: 'glide-select--sm',
  md: 'glide-select--md',
  lg: 'glide-select--lg',
};

function optionEquals(a, b) {
  return Object.is(a, b) || String(a) === String(b);
}

function findOption(options, value) {
  return options.find((opt) => optionEquals(opt.value, value)) || null;
}

/**
 * GlideSelect — ZenTime standard single-select dropdown.
 * Supports controlled (`value`) and uncontrolled (`defaultValue`) usage.
 */
export default function GlideSelect({
  options = [],
  value: valueProp,
  defaultValue,
  onChange,
  ariaLabel,
  id: idProp,
  disabled = false,
  className = '',
  showTags = false,
  accentColor,
  surfaceColor,
  highlightColor,
  textColor,
  size = 'md',
  radius = 8,
  menuWidth,
  placement = 'bottom',
  align = 'left',
  popDuration = 180,
  glideDuration = 220,
  rememberPosition = true,
  placeholder = 'Select…',
  fullWidth = false,
}) {
  const reactId = useId();
  const listboxId = `${reactId}-listbox`;
  const triggerId = idProp || `${reactId}-trigger`;
  const isControlled = valueProp !== undefined;
  const [internalValue, setInternalValue] = useState(
    defaultValue !== undefined ? defaultValue : options[0]?.value,
  );
  const value = isControlled ? valueProp : internalValue;

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuBox, setMenuBox] = useState(null);
  const [indicator, setIndicator] = useState({ top: 0, height: 0, ready: false });

  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const optionRefs = useRef([]);
  const lastIndicatorTop = useRef(null);

  const selected = useMemo(() => findOption(options, value), [options, value]);
  const selectedIndex = useMemo(
    () => options.findIndex((opt) => optionEquals(opt.value, value)),
    [options, value],
  );

  const reduced = prefersReducedMotion();
  const popMs = reduced ? 0 : popDuration;
  const glideMs = reduced ? 0 : glideDuration;

  const cssVars = {
    '--gs-radius': `${radius}px`,
    ...(accentColor ? { '--gs-accent': accentColor } : null),
    ...(surfaceColor ? { '--gs-surface': surfaceColor } : null),
    ...(highlightColor ? { '--gs-highlight': highlightColor } : null),
    ...(textColor ? { '--gs-text': textColor } : null),
    ...(menuWidth ? { '--gs-menu-width': typeof menuWidth === 'number' ? `${menuWidth}px` : menuWidth } : null),
  };

  const close = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
  }, []);

  const commit = useCallback((option) => {
    if (!option || option.disabled) return;
    if (!isControlled) setInternalValue(option.value);
    onChange?.(option.value, option);
    close();
    triggerRef.current?.focus({ preventScroll: true });
  }, [close, isControlled, onChange]);

  const measureMenuBox = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return null;
    const rect = trigger.getBoundingClientRect();
    const width = menuWidth
      ? (typeof menuWidth === 'number' ? menuWidth : parseFloat(menuWidth) || rect.width)
      : Math.max(rect.width, 160);
    const estimatedHeight = Math.min(280, 12 + options.length * 40);
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    let nextPlacement = placement;
    if (placement === 'bottom' && spaceBelow < estimatedHeight && spaceAbove > spaceBelow) {
      nextPlacement = 'top';
    } else if (placement === 'top' && spaceAbove < estimatedHeight && spaceBelow > spaceAbove) {
      nextPlacement = 'bottom';
    }

    let left = align === 'right' ? rect.right - width : rect.left;
    left = Math.min(Math.max(8, left), window.innerWidth - width - 8);
    const top = nextPlacement === 'top'
      ? Math.max(8, rect.top - estimatedHeight - 6)
      : Math.min(rect.bottom + 6, window.innerHeight - 8);

    return {
      top,
      left,
      width,
      placement: nextPlacement,
      triggerWidth: rect.width,
    };
  }, [align, menuWidth, options.length, placement]);

  const updateMenuPosition = useCallback(() => {
    const next = measureMenuBox();
    if (next) setMenuBox(next);
  }, [measureMenuBox]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    updateMenuPosition();
    const onScroll = () => updateMenuPosition();
    const onResize = () => updateMenuPosition();
    window.addEventListener('resize', onResize);
    // Capture scroll from nested containers without hijacking wheel.
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updateMenuPosition]);

  useLayoutEffect(() => {
    if (!open || activeIndex < 0) return;
    const node = optionRefs.current[activeIndex];
    if (!node || !menuRef.current) return;
    const menuRect = menuRef.current.getBoundingClientRect();
    const optRect = node.getBoundingClientRect();
    const top = optRect.top - menuRect.top + menuRef.current.scrollTop;
    const height = optRect.height;
    if (!rememberPosition || lastIndicatorTop.current == null) {
      setIndicator({ top, height, ready: true });
      lastIndicatorTop.current = top;
      return;
    }
    setIndicator({ top, height, ready: true });
    lastIndicatorTop.current = top;
  }, [open, activeIndex, rememberPosition, options]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      const t = event.target;
      if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, close]);

  useEffect(() => {
    if (!open) {
      lastIndicatorTop.current = null;
      setIndicator((prev) => ({ ...prev, ready: false }));
    }
  }, [open]);

  const openMenu = (focusSelected = true) => {
    if (disabled || options.length === 0) return;
    const idx = selectedIndex >= 0 ? selectedIndex : 0;
    setActiveIndex(focusSelected ? idx : 0);
    const box = measureMenuBox();
    if (box) setMenuBox(box);
    setOpen(true);
  };

  const moveActive = (delta) => {
    if (options.length === 0) return;
    setActiveIndex((prev) => {
      let next = prev < 0 ? (delta > 0 ? 0 : options.length - 1) : prev + delta;
      if (next < 0) next = options.length - 1;
      if (next >= options.length) next = 0;
      // Skip disabled
      let guard = 0;
      while (options[next]?.disabled && guard < options.length) {
        next = (next + (delta > 0 ? 1 : -1) + options.length) % options.length;
        guard += 1;
      }
      optionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
      return next;
    });
  };

  const onTriggerKeyDown = (event) => {
    if (disabled) return;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        if (!open) openMenu(true);
        else moveActive(event.key === 'ArrowDown' ? 1 : -1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (!open) openMenu(true);
        else if (activeIndex >= 0) commit(options[activeIndex]);
        break;
      case 'Escape':
        if (open) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
        break;
      case 'Home':
        if (open) {
          event.preventDefault();
          setActiveIndex(0);
        }
        break;
      case 'End':
        if (open) {
          event.preventDefault();
          setActiveIndex(options.length - 1);
        }
        break;
      default:
        break;
    }
  };

  const onMenuKeyDown = (event) => {
    onTriggerKeyDown(event);
  };

  const menu = menuBox
    ? createPortal(
      <AnimatePresence onExitComplete={() => { if (!open) setMenuBox(null); }}>
        {open ? (
          <motion.div
            key="glide-select-menu"
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-labelledby={triggerId}
            className={`glide-select__menu glide-select__menu--${menuBox.placement} glide-select__menu--align-${align}`}
            style={{
              ...cssVars,
              top: menuBox.top,
              left: menuBox.left,
              width: menuBox.width,
              '--gs-glide-ms': `${glideMs}ms`,
            }}
            initial={reduced ? false : { opacity: 0, y: menuBox.placement === 'top' ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: menuBox.placement === 'top' ? 4 : -4, scale: 0.99 }}
            transition={{ duration: popMs / 1000, ease: [0.22, 1, 0.36, 1] }}
            onKeyDown={onMenuKeyDown}
          >
            {indicator.ready && (
              <div
                className="glide-select__indicator"
                aria-hidden="true"
                style={{
                  transform: `translateY(${indicator.top}px)`,
                  height: indicator.height,
                  transition: rememberPosition && !reduced
                    ? `transform ${glideMs}ms cubic-bezier(0.22, 1, 0.36, 1), height ${glideMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
                    : 'none',
                }}
              />
            )}
            <ul className="glide-select__options" role="presentation">
              {options.map((option, index) => {
                const isSelected = optionEquals(option.value, value);
                const isActive = index === activeIndex;
                return (
                  <li key={`${String(option.value)}-${index}`} role="presentation">
                    <button
                      type="button"
                      role="option"
                      id={`${listboxId}-opt-${index}`}
                      ref={(node) => {
                        optionRefs.current[index] = node;
                      }}
                      className={[
                        'glide-select__option',
                        isSelected ? 'is-selected' : '',
                        isActive ? 'is-active' : '',
                        option.disabled ? 'is-disabled' : '',
                      ].filter(Boolean).join(' ')}
                      aria-selected={isSelected}
                      disabled={option.disabled}
                      tabIndex={-1}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => commit(option)}
                    >
                      <span className="glide-select__option-label">{option.label}</span>
                      {showTags && option.tag ? (
                        <span className="glide-select__option-tag">{option.tag}</span>
                      ) : null}
                      {isSelected ? (
                        <HiCheck className="glide-select__check" aria-hidden="true" />
                      ) : (
                        <span className="glide-select__check-spacer" aria-hidden="true" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </motion.div>
        ) : null}
      </AnimatePresence>,
      document.body,
    )
    : null;

  return (
    <div
      ref={rootRef}
      className={[
        'glide-select',
        SIZE_CLASS[size] || SIZE_CLASS.md,
        open ? 'is-open' : '',
        disabled ? 'is-disabled' : '',
        fullWidth ? 'glide-select--full' : '',
        className,
      ].filter(Boolean).join(' ')}
      style={cssVars}
    >
      <button
        type="button"
        id={triggerId}
        ref={triggerRef}
        className="glide-select__trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu(true))}
        onKeyDown={onTriggerKeyDown}
      >
        <span className={`glide-select__value${selected ? '' : ' is-placeholder'}`}>
          {selected?.label ?? placeholder}
        </span>
        {showTags && selected?.tag ? (
          <span className="glide-select__value-tag">{selected.tag}</span>
        ) : null}
        <HiChevronDown className="glide-select__chevron" aria-hidden="true" />
      </button>
      {menu}
    </div>
  );
}
