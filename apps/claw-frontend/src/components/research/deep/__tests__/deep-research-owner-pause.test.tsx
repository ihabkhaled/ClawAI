import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchOwnerPauseControls } from '@/components/research/deep/deep-research-owner-pause-controls';
import { DeepResearchChatStatus } from '@/enums/deep-research-chat.enum';
import { deepResearchOwnerPauseRepository } from '@/repositories/research/deep-research-owner-pause.repository';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { ApiClientError } from '@/services/shared/api-client';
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
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: {
    checkDisclosure: vi.fn(async () => ({
      findings: [{ category: 'PERSONAL', excerpt: 'a named person' }],
      revision: 'r1',
      recipients: [],
      sendAsWrittenAllowed: true,
      redacted: { topic: 'Solar panels', questions: [], focus: '[removed]' },
    })),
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

describe('a new focus for the rest of a paused job', () => {
  beforeEach(() => vi.clearAllMocks());
  const offered: DeepResearchOwnerPauseJob = {
    ...paused,
    topic: 'Solar panels',
    questions: [],
    focus: null,
    redirect: { searches: 41, pages: 120, minutes: 12 },
  };
  const ask = (focus: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Change focus' }));
    fireEvent.change(screen.getByLabelText('New focus'), { target: { value: focus } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue with this focus' }));
  };

  it('is offered only when the server offers it and the words of the job are at hand', () => {
    show(paused);
    expect(screen.queryByRole('button', { name: 'Change focus' })).toBeNull();
    cleanup();
    show({ ...offered, topic: undefined });
    expect(screen.queryByRole('button', { name: 'Change focus' })).toBeNull();
  });

  it('shows what is left before it sends the new focus with the pause it answers', async () => {
    show(offered);
    fireEvent.click(screen.getByRole('button', { name: 'Change focus' }));
    expect(screen.getByTestId('deep-research-redirect').textContent).toContain(
      '41 searches, 120 pages, 12 minutes',
    );
    expect(screen.getByRole('button', { name: 'Continue with this focus' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('New focus'), { target: { value: ' costs ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue with this focus' }));
    await waitFor(() =>
      expect(deepResearchOwnerPauseRepository.resume).toHaveBeenCalledWith(
        'job-1',
        { pauseId: 'pause-1', revision: 3 },
        { focus: 'costs' },
      ),
    );
  });

  it('asks about private details, then sends the same focus with the answer', async () => {
    vi.mocked(deepResearchOwnerPauseRepository.resume).mockRejectedValueOnce(
      new ApiClientError({
        message: 'refused',
        status: 409,
        code: 'DEEP_DISCLOSURE_CONSENT_REQUIRED',
      }),
    );
    show(offered);
    ask('write to a named person');
    fireEvent.click(await screen.findByTestId('deep-disclosure-send'));
    await waitFor(() =>
      expect(deepResearchOwnerPauseRepository.resume).toHaveBeenLastCalledWith(
        'job-1',
        { pauseId: 'pause-1', revision: 3 },
        {
          focus: 'write to a named person',
          disclosureConsent: { revision: 'r1', locale: 'en' },
        },
      ),
    );
    expect(deepResearchRepository.checkDisclosure).toHaveBeenCalledWith({
      topic: 'Solar panels',
      questions: [],
      focus: 'write to a named person',
    });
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
