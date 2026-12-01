import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

/** A dialog opened by state from a plain button: no `DialogTrigger` for Radix to remember. */
function ControlledDialog({ removeOpener = false }: { removeOpener?: boolean }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      {removeOpener && open ? null : (
        <button type="button" onClick={() => setOpen(true)}>
          open it
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>title</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  );
}

describe('DialogContent returns focus', () => {
  // WCAG 2.4.3: without this a keyboard user is dropped on <body> and starts the page again.
  it('puts focus back on the control that opened a controlled dialog', async () => {
    const user = userEvent.setup();
    render(<ControlledDialog />);
    const opener = screen.getByRole('button', { name: 'open it' });
    opener.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('closes cleanly when the opener is gone', async () => {
    const user = userEvent.setup();
    render(<ControlledDialog removeOpener />);
    await user.click(screen.getByRole('button', { name: 'open it' }));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
