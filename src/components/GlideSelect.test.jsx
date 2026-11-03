import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import GlideSelect from './GlideSelect';

describe('GlideSelect', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query) => ({
      matches: String(query).includes('prefers-reduced-motion'),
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

  it('renders the selected label and accessible trigger', () => {
    const html = renderToStaticMarkup(
      <GlideSelect
        ariaLabel="Export format"
        value="png"
        options={[
          { value: 'png', label: 'PNG', tag: 'Lossless' },
          { value: 'jpg', label: 'JPG', tag: 'Smallest' },
        ]}
        showTags
      />,
    );
    expect(html).toContain('aria-label="Export format"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('PNG');
    expect(html).toContain('Lossless');
  });

  it('shows placeholder when value is missing', () => {
    const html = renderToStaticMarkup(
      <GlideSelect
        ariaLabel="Pick"
        value=""
        placeholder="Choose one"
        options={[{ value: 'a', label: 'Alpha' }]}
      />,
    );
    expect(html).toContain('Choose one');
  });
});
