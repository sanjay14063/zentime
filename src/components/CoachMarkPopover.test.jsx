import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CoachMarkPopover from './CoachMarkPopover.jsx';
import { COACH_MARKS } from '../services/tutorialContent.js';

const mark = COACH_MARKS.find((m) => m.id === 'pomodoro-controls');
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('CoachMarkPopover', () => {
  it('is a labelled, non-modal dialog that leaves the page usable', () => {
    const html = renderToStaticMarkup(<CoachMarkPopover mark={mark} index={0} total={2} />);
    expect(html).toMatch(/role="dialog"/);
    expect(html).toMatch(/aria-modal="false"/);
    const labelledBy = html.match(/aria-labelledby="([^"]+)"/)[1];
    const describedBy = html.match(/aria-describedby="([^"]+)"/)[1];
    expect(html).toContain(`id="${labelledBy}"`);
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).not.toMatch(/autofocus/i);
  });

  it('shows the tip, its position on the page and both ways out', () => {
    const body = text(renderToStaticMarkup(<CoachMarkPopover mark={mark} index={1} total={2} />));
    expect(body).toContain(mark.title);
    expect(body).toContain(mark.body.slice(0, 30));
    expect(body).toContain('Tip 2 of 2');
    expect(body).toContain('Got it');
    expect(body).toContain('Hide tips');
  });

  it('omits the counter for a page with a single tip', () => {
    const single = COACH_MARKS.find((m) => m.id === 'stats-monthly');
    const body = text(renderToStaticMarkup(<CoachMarkPopover mark={single} index={0} total={1} />));
    expect(body).not.toContain('Tip 1 of 1');
  });

  it('names the close button after the tip', () => {
    const html = renderToStaticMarkup(<CoachMarkPopover mark={mark} index={0} total={1} />);
    expect(html).toContain(`aria-label="Dismiss tip: ${mark.title}"`);
  });

  it('stays hidden until it has been measured and placed', () => {
    const hidden = renderToStaticMarkup(<CoachMarkPopover mark={mark} index={0} total={1} measured={false} />);
    expect(hidden).toMatch(/visibility:hidden/);
    const placed = renderToStaticMarkup(
      <CoachMarkPopover mark={mark} index={0} total={1} placement="top" top={40} left={12} arrow={60} />,
    );
    expect(placed).toContain('coach-mark--top');
    expect(placed).toMatch(/top:40px/);
    expect(placed).toMatch(/--coach-mark-arrow:60px/);
  });
});
