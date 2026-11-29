import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ThreadSafetyAction } from '@/enums/thread-safety-action.enum';
import { ThreadSafetyFindingKind } from '@/enums/thread-safety-finding-kind.enum';
import { createThreadSafetyRequest } from '@/utilities/thread-safety-request.utility';

import { ThreadSafetyBlockNotice } from '../thread-safety-block-notice';

const mutate = vi.fn();
const state = vi.hoisted(() => ({ acknowledged: false }));

vi.mock('@/hooks/threads/use-thread-safety-resolution', () => ({
  useThreadSafetyResolution: () => ({
    t: (key: string) => key,
    acknowledged: state.acknowledged,
    setAcknowledged: (value: boolean) => {
      state.acknowledged = value;
    },
    resolve: { mutate, isPending: false, isError: false, error: null },
  }),
}));

const block = {
  reasons: ['POSSIBLE_PII'],
  findings: [
    {
      reason: 'POSSIBLE_PII',
      kind: ThreadSafetyFindingKind.Account,
      excerpt: 'account ••••0008 for donations',
      consentable: true,
    },
  ],
  canRedact: true,
  canConsent: true,
};

describe('ThreadSafetyBlockNotice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.acknowledged = false;
  });

  it('names each flagged passage with its kind', () => {
    render(<ThreadSafetyBlockNotice publicationId="p1" block={block} />);

    expect(screen.getByRole('alert')).toHaveTextContent('chat.threadFixSafetyTitle');
    expect(screen.getByRole('alert')).toHaveTextContent('chat.threadFixSafetyKindAccount');
    expect(screen.getByRole('alert')).toHaveTextContent('account ••••0008');
  });

  it('hides the details with one press', () => {
    render(<ThreadSafetyBlockNotice publicationId="p1" block={block} />);

    fireEvent.click(screen.getByRole('button', { name: 'chat.threadFixSafetyHide' }));

    expect(mutate).toHaveBeenCalledWith(ThreadSafetyAction.Redact);
  });

  // Owner 2026-11-29: consent is explicit.
  it('keeps them only after the confirmation is ticked', () => {
    const { rerender } = render(<ThreadSafetyBlockNotice publicationId="p1" block={block} />);
    const keep = screen.getByRole('button', { name: 'chat.threadFixSafetyKeep' });
    expect(keep).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox'));
    rerender(<ThreadSafetyBlockNotice publicationId="p1" block={block} />);
    fireEvent.click(screen.getByRole('button', { name: 'chat.threadFixSafetyKeep' }));

    expect(mutate).toHaveBeenCalledWith(ThreadSafetyAction.Consent);
  });

  it('offers no consent when something may never be published, nor anything on an old reply', () => {
    render(<ThreadSafetyBlockNotice publicationId="p1" block={{ ...block, canConsent: false }} />);
    expect(screen.queryByRole('checkbox')).toBeNull();

    render(
      <ThreadSafetyBlockNotice
        publicationId="p2"
        block={{ reasons: block.reasons, findings: block.findings }}
      />,
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('sends the confirmation only with a consent', () => {
    expect(createThreadSafetyRequest(ThreadSafetyAction.Consent).acknowledged).toBe(true);
    expect(createThreadSafetyRequest(ThreadSafetyAction.Redact)).not.toHaveProperty('acknowledged');
  });
});
