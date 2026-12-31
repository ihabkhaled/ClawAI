import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchOwnerPauseControls } from '@/components/research/deep/deep-research-owner-pause-controls';
import { DeepResearchChatStatus } from '@/enums/deep-research-chat.enum';
import { deepResearchOwnerPauseRepository } from '@/repositories/research/deep-research-owner-pause.repository';
import type { DeepResearchOwnerPauseJob } from '@/types/deep-research-owner-pause.types';
import { canCancelDeepJob, toDeepResearchChatJob } from '@/utilities/deep-research-chat.utility';
import { deepJobPollDelayMs } from '@/utilities/deep-research-status.utility';

vi.mock('@/lib/i18n', async () =>
  (
    await import('@/components/research/deep/chat/__tests__/deep-chat-i18n.mock')
  ).deepChatI18nModule(),
);
vi.mock('@/repositories/research/deep-research-owner-pause.repository', () => ({
  deepResearchOwnerPauseRepository: {
    pause: vi.fn(async () => {}),
    resume: vi.fn(async () => {}),
    finish: vi.fn(async () => {}),
  },
}));

const show = (job: DeepResearchOwnerPauseJob) => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<DeepResearchOwnerPauseControls job={job} />, { wrapper });
};

const paused: DeepResearchOwnerPauseJob = {
  id: 'job-1',
  status: 'PAUSED_OWNER',
  queriesUsed: 2,
  pause: {
    reason: 'OWNER',
    pauseId: 'pause-1',
    revision: 3,
    deadlineAt: '2027-01-02T10:00:00.000Z',
  },
};

describe('the owner pause controls', () => {
  beforeEach(() => vi.clearAllMocks());

  it('draws nothing when the server offers nothing', () => {
    const { container } = show({ id: 'job-1', status: 'RUNNING', queriesUsed: 0 });
    expect(container).toBeEmptyDOMElement();
  });

  it('pauses a job the server says may be paused', async () => {
    show({ id: 'job-1', status: 'RUNNING', queriesUsed: 0, canPause: true });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    await waitFor(() =>
      expect(deepResearchOwnerPauseRepository.pause).toHaveBeenCalledWith('job-1'),
    );
  });

  it('says the pause comes after the current step, with no second button', () => {
    show({ id: 'job-1', status: 'RUNNING', queriesUsed: 0, pauseRequested: true });
    expect(screen.getByRole('status').textContent).toContain('current step');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('resumes the pause it shows and tells until when it can', async () => {
    show(paused);
    expect(screen.getByTestId('deep-research-owner-pause').textContent).toContain('Jan 2');
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() =>
      expect(deepResearchOwnerPauseRepository.resume).toHaveBeenCalledWith('job-1', {
        pauseId: 'pause-1',
        revision: 3,
      }),
    );
  });

  it('finishes only after the person confirms', async () => {
    show(paused);
    fireEvent.click(screen.getByRole('button', { name: 'Finish now' }));
    expect(deepResearchOwnerPauseRepository.finish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Write the report' }));
    await waitFor(() =>
      expect(deepResearchOwnerPauseRepository.finish).toHaveBeenCalledWith('job-1', {
        pauseId: 'pause-1',
        revision: 3,
      }),
    );
  });
});

describe('a paused job with nothing searched yet', () => {
  it('offers resume and no finish, which the server would refuse', () => {
    show({ ...paused, queriesUsed: 0 });
    expect(screen.getByRole('button', { name: 'Resume' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Finish now' })).toBeNull();
  });
});

describe('a job its owner paused, elsewhere in the web', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const createdAt = '2026-12-31T00:00:00.000Z';
  const now = Date.parse(createdAt) + 2 * DAY;

  it('is still asked about after it went on, until it expires', () => {
    const running = { status: 'RUNNING', createdAt };
    expect(deepJobPollDelayMs(running, now)).toBe(false);
    const expiresAt = new Date(now + DAY).toISOString();
    expect(deepJobPollDelayMs({ ...running, expiresAt }, now)).not.toBe(false);
  });

  it('can be cancelled from the chat card, and the card keeps what the server offers', () => {
    const job = toDeepResearchChatJob({
      id: 'job-1',
      status: DeepResearchChatStatus.PAUSED_OWNER,
      stage: null,
      queuePosition: null,
      queriesUsed: 1,
      pagesRead: 0,
      sourcesFound: 0,
      createdAt,
      finishedAt: null,
      threadId: null,
      canPause: true,
      pauseRequested: true,
      expiresAt: createdAt,
    });
    expect(job).toMatchObject({ canPause: true, pauseRequested: true, expiresAt: createdAt });
    expect(canCancelDeepJob(job)).toBe(true);
  });
});
