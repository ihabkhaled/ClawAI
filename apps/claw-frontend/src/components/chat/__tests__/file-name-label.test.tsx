import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FileNameLabel } from '@/components/chat/file-name-label';

describe('FileNameLabel', () => {
  it('keeps a long name on one clipped line on touch screens too, with the full name on hover', () => {
    const name = 'ClawAI_NVIDIA_Investigative_Research_Prompt.txt';
    render(<FileNameLabel filename={name} />);
    const label = screen.getByText(name);
    expect(label).toHaveAttribute('title', name);
    expect(label.className).toContain('truncate-fixed');
    // `truncate` alone wraps anywhere on touch (globals.css); it must never be the clipping class here.
    expect(label.className).not.toMatch(/(^|\s)truncate(\s|$)/u);
  });

  it('starts beside its icon whichever way the name is written', () => {
    // A block as wide as the card puts an Arabic name at the far edge of an English card, and the reverse.
    render(<FileNameLabel filename="تقرير.pdf" />);
    const label = screen.getByText('تقرير.pdf');
    expect(label).toHaveClass('w-fit', 'max-w-full');
    expect(label).toHaveAttribute('dir', 'auto');
  });

  it('leaves out direction marks that make a program look like a picture', () => {
    render(<FileNameLabel filename={'holiday\u202Egpj.exe'} />);
    expect(screen.getByText('holidaygpj.exe')).toHaveAttribute('title', 'holidaygpj.exe');
  });
});
