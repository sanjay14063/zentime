import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import Stepper, { Step } from './Stepper';

const render = (props = {}) => renderToStaticMarkup(
  <Stepper backButtonText="Back" nextButtonText="Continue" {...props}>
    <Step title="Welcome">
      <p>Hello</p>
    </Step>
    <Step title="Plan">
      <p>Choose</p>
    </Step>
    <Step title="Done">
      <p>Finish up</p>
    </Step>
  </Stepper>,
);

describe('Stepper', () => {
  it('renders the active step title, progress and continue control', () => {
    const html = render({ initialStep: 1 });
    expect(html).toContain('Step 1 of 3');
    expect(html).toMatch(/role="progressbar"[^>]*aria-valuenow="1"/);
    expect(html).toMatch(/<h2[^>]*>Welcome<\/h2>/);
    expect(html).toContain('Hello');
    expect(html).toContain('Continue');
    expect(html).not.toContain('Back');
    expect(html).not.toContain('Finish');
  });

  it('shows Back on later steps and Finish on the last step', () => {
    const middle = render({ initialStep: 2 });
    expect(middle).toContain('Back');
    expect(middle).toContain('Continue');
    expect(middle).toMatch(/<h2[^>]*>Plan<\/h2>/);

    const last = render({ initialStep: 3 });
    expect(last).toContain('Back');
    expect(last).toContain('Finish');
    expect(last).not.toContain('Continue');
    expect(last).toMatch(/<h2[^>]*>Done<\/h2>/);
  });

  it('exposes one indicator per step', () => {
    const html = render();
    expect(html.match(/class="[^"]*stepper__indicator(?:\s|")/g)?.length).toBe(3);
  });
});
