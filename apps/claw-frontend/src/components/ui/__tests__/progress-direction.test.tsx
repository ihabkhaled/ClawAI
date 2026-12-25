import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Progress } from '@/components/ui/progress';

const COMPONENTS = resolve(__dirname, '../..');

function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return name === '__tests__' ? [] : sources(path);
    }
    return name.endsWith('.tsx') ? [path] : [];
  });
}

describe('Progress in a right-to-left language', () => {
  // The daily quota bar on My Plan filled from the left in Arabic.
  it('mirrors itself, so it fills from the right and leaves left-to-right alone', () => {
    render(<Progress value={30} aria-label="quota" />);

    expect(screen.getByRole('progressbar')).toHaveClass('rtl:-scale-x-100');
  });

  it('is not mirrored a second time by any caller', () => {
    const flipped = sources(COMPONENTS).filter((path) =>
      /<Progress\b[^>]*scale-x/u.test(readFileSync(path, 'utf8')),
    );

    expect(flipped).toEqual([]);
  });
});
