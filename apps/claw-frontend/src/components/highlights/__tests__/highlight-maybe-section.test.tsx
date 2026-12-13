import { HighlightErrorCode, HighlightJobStatus } from '@claw/shared-types';
import { QueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightMaybeSection } from '@/components/highlights/highlight-maybe-section';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import {
  englishT,
  highlightClip,
  highlightJob,
  highlightMaybe,
  highlightMaybeList,
} from '@/utilities/__tests__/highlight-ui.fixture';
import { highlightErrorMessageKey } from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/utilities/toast.utility', () => ({
  showToast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: { listMaybes: vi.fn(), pickMaybe: vi.fn() },
}));

const listMaybes = vi.mocked(highlightRepository.listMaybes);
const pickMaybe = vi.mocked(highlightRepository.pickMaybe);
const finished = highlightJob({ status: HighlightJobStatus.COMPLETED });

function show(job = finished, allowNewWork = true): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(<HighlightMaybeSection job={job} allowNewWork={allowNewWork} />, {
    wrapper: createHighlightWrapper(client),
  });
  return client;
}

const pickButton = (): HTMLElement =>
  screen.getByRole('button', { name: 'Make the clip from 2:00 to 2:30' });

describe('HighlightMaybeSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists a maybe with its score, range, reason and price', async () => {
    listMaybes.mockResolvedValue(highlightMaybeList());
    show();
    expect(await screen.findByRole('heading', { name: 'Maybe clips' })).toBeInTheDocument();
    expect(screen.getByText('AI score 48')).toBeInTheDocument();
    expect(screen.getByText('2:00 to 2:30 in the video')).toBeInTheDocument();
    expect(screen.getByText('Costs $0.03')).toBeInTheDocument();
    expect(screen.getByText(/lands only with the context/)).toBeInTheDocument();
    expect(pickButton()).toBeEnabled();
  });

  it('shows nothing when there are no maybes', async () => {
    listMaybes.mockResolvedValue(highlightMaybeList({ items: [], openPlaces: 0 }));
    show();
    await waitFor(() => expect(listMaybes).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Maybe clips' })).not.toBeInTheDocument();
  });

  it('asks nothing for a viewer who cannot start new work or a job that is not finished', () => {
    show(finished, false);
    show(highlightJob({ status: HighlightJobStatus.RUNNING }));
    expect(listMaybes).not.toHaveBeenCalled();
  });

  it('asks to confirm, then picks with an empty body and refreshes the lists', async () => {
    listMaybes.mockResolvedValue(highlightMaybeList());
    pickMaybe.mockResolvedValue(highlightClip());
    const client = show();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await screen.findByRole('heading', { name: 'Maybe clips' });
    fireEvent.click(pickButton());
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/It costs \$0\.03/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make the clip' }));
    await waitFor(() => expect(showToast.success).toHaveBeenCalled());
    expect(pickMaybe).toHaveBeenCalledWith('job-1', 'candidate-1', {});
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.highlights.maybesRoot('job-1'),
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.highlights.clips('job-1') });
  });

  it('carries the raised maximum and says so in the dialog', async () => {
    listMaybes.mockResolvedValue(highlightMaybeList({ requiredApprovedMaxMicroUsd: 1_250_000 }));
    pickMaybe.mockResolvedValue(highlightClip());
    show();
    await screen.findByRole('heading', { name: 'Maybe clips' });
    fireEvent.click(pickButton());
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/raised to \$1\.25/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make the clip' }));
    await waitFor(() => expect(pickMaybe).toHaveBeenCalled());
    expect(pickMaybe).toHaveBeenCalledWith('job-1', 'candidate-1', {
      approvedMaxMicroUsd: 1_250_000,
    });
  });

  it('does not pick when the dialog is cancelled', async () => {
    listMaybes.mockResolvedValue(highlightMaybeList());
    show();
    await screen.findByRole('heading', { name: 'Maybe clips' });
    fireEvent.click(pickButton());
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(pickMaybe).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the translated reason when the server refuses the pick', async () => {
    listMaybes.mockResolvedValue(highlightMaybeList());
    pickMaybe.mockRejectedValue(
      Object.assign(new Error('refused'), { code: HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_LOW }),
    );
    show();
    await screen.findByRole('heading', { name: 'Maybe clips' });
    fireEvent.click(pickButton());
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Make the clip' }),
    );
    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(showToast.error).toHaveBeenCalledWith(
      expect.objectContaining({
        description: englishT(
          highlightErrorMessageKey(HighlightErrorCode.HIGHLIGHT_APPROVAL_TOO_LOW),
        ),
      }),
    );
  });

  it('falls back to the pick error for an unknown failure', async () => {
    listMaybes.mockResolvedValue(highlightMaybeList());
    pickMaybe.mockRejectedValue(new Error('boom'));
    show();
    await screen.findByRole('heading', { name: 'Maybe clips' });
    fireEvent.click(pickButton());
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Make the clip' }),
    );
    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(showToast.error).toHaveBeenCalledWith(
      expect.objectContaining({ description: englishT('highlights.maybe.error') }),
    );
  });

  it('disables every pick and says why while the job cannot take one', async () => {
    listMaybes.mockResolvedValue(
      highlightMaybeList({
        canPick: false,
        items: [
          highlightMaybe(),
          highlightMaybe({ id: 'candidate-2', startMs: 300_000, endMs: 330_000 }),
        ],
      }),
    );
    show();
    await screen.findByRole('heading', { name: 'Maybe clips' });
    expect(screen.getByRole('status')).toHaveTextContent(englishT('highlights.maybe.locked'));
    for (const button of screen.getAllByRole('button')) {
      expect(button).toBeDisabled();
    }
  });

  it('offers a retry when the list cannot be loaded', async () => {
    listMaybes.mockRejectedValue(new Error('down'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      englishT('highlights.maybe.loadError'),
    );
    listMaybes.mockResolvedValue(highlightMaybeList());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: 'Maybe clips' })).toBeInTheDocument();
  });
});
