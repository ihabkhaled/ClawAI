import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Switch } from '@/components/ui/switch';

describe('Switch mobile layout', () => {
  it('provides a 44px touch target around the compact visual track', () => {
    render(<Switch checked={false} onCheckedChange={vi.fn()} aria-label="Setting" />);

    expect(screen.getByRole('switch', { name: 'Setting' })).toHaveClass('h-11', 'w-11');
  });
});

describe('Switch in right-to-left', () => {
  it('slides the knob toward the start in RTL, so it stays inside the track', () => {
    const { rerender } = render(<Switch checked onCheckedChange={vi.fn()} aria-label="Setting" />);
    const knob = (): Element | null =>
      screen.getByRole('switch', { name: 'Setting' }).firstElementChild;

    expect(knob()).toHaveClass('translate-x-5', 'rtl:-translate-x-5');

    rerender(<Switch checked={false} onCheckedChange={vi.fn()} aria-label="Setting" />);
    expect(knob()).toHaveClass('translate-x-0');
    expect(knob()).not.toHaveClass('rtl:-translate-x-5');
  });
});
