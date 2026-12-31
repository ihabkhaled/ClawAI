import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MarkdownRenderer } from '@/lib/markdown/markdown-renderer';

const FOOTNOTE = 'Claim.[^1]\n\n[^1]: Source.';

describe('footnote links', () => {
  it('jump inside the same tab to their own answer', () => {
    const { container } = render(
      <>
        <MarkdownRenderer content={FOOTNOTE} />
        <MarkdownRenderer content={`${FOOTNOTE} `} />
      </>,
    );
    const links = [...container.querySelectorAll('a[href^="#"]')];
    expect(links).toHaveLength(4);
    const targets = links.map((link) => {
      expect(link.getAttribute('target')).toBeNull();
      return document.getElementById(link.getAttribute('href')?.slice(1) ?? '');
    });
    expect(targets.every((target) => target !== null)).toBe(true);
    expect(new Set(targets).size).toBe(4);
  });

  it('still opens a web link in a new tab', () => {
    const { container } = render(<MarkdownRenderer content="[a](https://example.com)" />);
    expect(container.querySelector('a')?.getAttribute('target')).toBe('_blank');
  });
});
