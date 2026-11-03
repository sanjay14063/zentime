import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import TypewriterText from './TypewriterText';

describe('TypewriterText', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the full string for assistive tech immediately', () => {
    const html = renderToStaticMarkup(
      <TypewriterText text="Welcome back" onceKey="test-welcome" />,
    );
    expect(html).toContain('typewriter__sr-only');
    expect(html).toContain('Welcome back');
    expect(html).toContain('aria-hidden="true"');
  });

  it('shows full visual text with no caret when motion cannot run', () => {
    // Node / SSR has no window.matchMedia — prefersReducedMotion is true.
    const html = renderToStaticMarkup(
      <TypewriterText text="Ready" onceKey="reduced" showCaret />,
    );
    expect(html).toContain('Ready');
    expect(html).not.toContain('typewriter__caret');
    expect(html).toMatch(/typewriter__visual[^>]*>Ready</);
  });
});
