import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../contexts/tutorialContext', () => ({
  useTutorial: () => ({ tipsEnabled: true, openWalkthrough: () => {}, setTipsEnabled: () => {} }),
}));

const { LearnZenTimeContent } = await import('./LearnZenTimePanel.jsx');
const { FEATURE_GUIDES } = await import('../../services/tutorialContent.js');

const render = (props = {}) => renderToStaticMarkup(
  <LearnZenTimeContent
    tipsEnabled
    onRestart={() => {}}
    onTipsChange={() => {}}
    onOpenRoute={() => {}}
    {...props}
  />,
);
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('Learn ZenTime panel', () => {
  it('offers to restart the walkthrough', () => {
    const body = text(render());
    expect(body).toContain('Learn ZenTime');
    expect(body).toContain('Restart walkthrough');
  });

  it('reflects whether tips are on', () => {
    expect(render({ tipsEnabled: true })).toMatch(/<input type="checkbox" checked=""\/>/);
    expect(render({ tipsEnabled: false })).toMatch(/<input type="checkbox"\/>/);
  });

  it('explains every major feature in a collapsible section', () => {
    const html = render();
    expect(html.match(/<details/g)).toHaveLength(FEATURE_GUIDES.length);
    for (const guide of FEATURE_GUIDES) {
      expect(html).toContain(`>${guide.title}</summary>`);
      if (guide.routeLabel) expect(text(html)).toContain(guide.routeLabel);
    }
  });
});
