import React, { useEffect, useMemo, useRef, useState } from 'react';
import { prefersReducedMotion } from '../ui/motionPresets';
import './TypewriterText.css';

const SESSION_PREFIX = 'zt-typewriter:';

function alreadyPlayed(onceKey) {
  if (!onceKey || typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(`${SESSION_PREFIX}${onceKey}`) === '1';
  } catch {
    return false;
  }
}

function markPlayed(onceKey) {
  if (!onceKey || typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(`${SESSION_PREFIX}${onceKey}`, '1');
  } catch {
    /* private mode / quota */
  }
}

/**
 * Occasional typewriter for welcome / empty-state copy.
 * Screen readers receive the full string immediately via a visually hidden node.
 * Respects prefers-reduced-motion and optional onceKey (session).
 */
export default function TypewriterText({
  text,
  as: Tag = 'span',
  className = '',
  /** ms per character — keep short so content remains quick to read */
  charMs = 22,
  startDelayMs = 60,
  /** Play at most once per browser session when set */
  onceKey = null,
  showCaret = true,
  onComplete,
}) {
  const reduced = prefersReducedMotion();
  const full = useMemo(() => String(text ?? ''), [text]);
  const skip = reduced || !full || alreadyPlayed(onceKey);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [visible, setVisible] = useState(skip ? full : '');
  const [done, setDone] = useState(skip);

  useEffect(() => {
    if (skip) {
      setVisible(full);
      setDone(true);
      return undefined;
    }

    let cancelled = false;
    let index = 0;
    let tickId = 0;
    setVisible('');
    setDone(false);

    const finish = () => {
      if (cancelled) return;
      setDone(true);
      markPlayed(onceKey);
      onCompleteRef.current?.();
    };

    const startId = window.setTimeout(() => {
      const tick = () => {
        if (cancelled) return;
        index += 1;
        setVisible(full.slice(0, index));
        if (index >= full.length) {
          finish();
          return;
        }
        const pause = /[\s.,—–-]/.test(full[index - 1]) ? charMs * 1.55 : charMs;
        tickId = window.setTimeout(tick, pause);
      };
      tick();
    }, startDelayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(startId);
      window.clearTimeout(tickId);
    };
  }, [full, skip, charMs, startDelayMs, onceKey]);

  const caret = showCaret && !done && !skip;

  return (
    <Tag className={`typewriter ${className}`.trim()}>
      <span className="typewriter__sr-only">{full}</span>
      <span className="typewriter__visual" aria-hidden="true">
        {visible}
        {caret ? <span className="typewriter__caret" /> : null}
      </span>
    </Tag>
  );
}
