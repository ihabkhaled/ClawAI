import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { badgeVariants } from '@/components/ui/badge';
import { Toast, ToastClose, ToastProvider, ToastViewport } from '@/components/ui/toast';

vi.mock('@/hooks/use-close-label', () => ({ useCloseLabel: () => 'Close' }));

describe('shared primitives stay accessible', () => {
  // axe `button-name` (critical): the toast close button is an icon only.
  it('names the toast close button', () => {
    render(
      <ToastProvider>
        <Toast>
          <ToastClose />
        </Toast>
        <ToastViewport />
      </ToastProvider>,
    );

    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  // The bright status tokens on their own tint measure 2 to 3.2:1; 12px text needs 4.5:1.
  it.each(['success', 'warning', 'info'] as const)(
    'gives the %s badge a dark text shade in the light theme',
    (variant) => {
      const lightText = badgeVariants({ variant })
        .split(' ')
        .filter((name) => name.startsWith('text-') && name !== 'text-xs');

      expect(lightText).toEqual([expect.stringMatching(/^text-(emerald|amber|blue)-800$/)]);
    },
  );
});
