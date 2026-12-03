import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * `__cta-primary` and `__cta-secondary` are drawn on two grounds: inside the inverted `__cta` panel (ground is the
 * ink colour) and bare on the page (ground is the paper colour). The secondary button used to be written for the
 * panel only: paper-coloured text and border, so on the page, in both themes, it was paper on paper and the
 * "Create an account" and "Platforms" buttons of /features/live-intelligence were invisible.
 */
const GLOBALS = readFileSync(resolve(__dirname, '../../../app/globals.css'), 'utf8').replaceAll(
  /\/\*[\s\S]*?\*\//gu,
  '',
);

/** The declarations of every rule whose selector list names `selector`, joined. */
function declarations(selector: string): string {
  const rules = [...GLOBALS.matchAll(/([^{}]+)\{([^{}]*)\}/gu)];
  return rules
    .filter(([, list]) => (list ?? '').split(',').some((item) => item.trim() === selector))
    .map(([, , body]) => body ?? '')
    .join(' ');
}

describe('editorial call-to-action buttons on both grounds', () => {
  it('draws the bare secondary button in the ink colour, which reads on the paper ground', () => {
    const bare = declarations('.editorial-comparison__cta-secondary');

    expect(bare).toMatch(/color:\s*var\(--editorial-ink\)/u);
    expect(bare).toMatch(/border:\s*1px solid var\(--editorial-ink\)/u);
  });

  it('keeps the paper colour for a secondary button inside the inverted panel', () => {
    const inPanel = declarations('.editorial-comparison__cta .editorial-comparison__cta-secondary');

    expect(inPanel).toMatch(/color:\s*var\(--editorial-paper\)/u);
    expect(inPanel).toMatch(/border-color:\s*var\(--editorial-paper\)/u);
  });

  it('draws a focus ring that shows on the ground the button is on', () => {
    expect(declarations('.editorial-comparison__cta-primary:focus-visible')).toMatch(
      /outline:\s*3px solid var\(--editorial-ink\)/u,
    );
    expect(
      declarations('.editorial-comparison__cta .editorial-comparison__cta-primary:focus-visible'),
    ).toMatch(/outline-color:\s*var\(--editorial-paper\)/u);
  });
});
