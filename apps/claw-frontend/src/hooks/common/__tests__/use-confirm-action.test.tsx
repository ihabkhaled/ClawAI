import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useConfirmAction } from '@/hooks/common/use-confirm-action';

const setup = () => {
  const run = vi.fn();
  const hook = renderHook(() =>
    useConfirmAction(run, (id) => ({
      title: 'Delete?',
      description: id,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
    })),
  );
  return { run, ...hook };
};

describe('useConfirmAction', () => {
  it('asks first and runs only on confirm', () => {
    const { run, result } = setup();
    act(() => result.current.request('c1'));
    expect(run).not.toHaveBeenCalled();
    expect(result.current.confirmDialogProps).toMatchObject({ open: true, description: 'c1' });
    act(() => result.current.confirmDialogProps.onConfirm());
    expect(run).toHaveBeenCalledExactlyOnceWith('c1');
    expect(result.current.confirmDialogProps.open).toBe(false);
  });

  it('does nothing when the dialog is closed', () => {
    const { run, result } = setup();
    act(() => result.current.request('c1'));
    act(() => result.current.confirmDialogProps.onOpenChange(false));
    expect(result.current.confirmDialogProps.open).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});
