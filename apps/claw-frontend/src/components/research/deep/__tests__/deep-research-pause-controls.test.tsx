import type { DeepResearchMoneyView } from '@claw/shared-types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchPauseControls } from '@/components/research/deep/deep-research-pause-controls';
import { DeepResearchPauseReason } from '@/enums/deep-research.enum';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import type { DeepResearchPauseJob } from '@/types/deep-research-pause.types';
import {
  canFinishDeepJob,
  deepBudgetQuestionOf,
  deepTopUpAmountOf,
} from '@/utilities/deep-research-pause.utility';

vi.mock('@/lib/i18n', async () =>
  (
    await import('@/components/research/deep/chat/__tests__/deep-chat-i18n.mock')
  ).deepChatI18nModule(),
);
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('@/utilities', async (original) => ({ ...(await original<object>()), showToast: toast }));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: { topUp: vi.fn(), finish: vi.fn() },
}));

const money: DeepResearchMoneyView = {
  limitMicroUsd: 9_000_000,
  usedMicroUsd: 8_000_000,
  heldMicroUsd: 0,
  leftMicroUsd: 1_000_000,
  lines: [],
  final: null,
};
const topUp = { minMicroUsd: 1_000_000, maxMicroUsd: 5_000_000 };
const paused: DeepResearchPauseJob = {
  id: 'job-1',
  status: 'PAUSED_BUDGET',
  queriesUsed: 3,
  cancelRequested: false,
  money,
  pause: {
    reason: DeepResearchPauseReason.BUDGET_REACHED,
    deadlineAt: null,
    pauseId: 'pause-1',
    revision: 2,
    topUp,
  },
} as DeepResearchPauseJob;
const running = { ...paused, status: 'RUNNING', pause: null } as DeepResearchPauseJob;

const show = (job: DeepResearchPauseJob) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DeepResearchPauseControls job={job} />
    </QueryClientProvider>,
  );
const type = (value: string): void => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });
};
const submit = (): HTMLElement => screen.getByRole('button', { name: /continue|add/i });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(deepResearchRepository.topUp).mockResolvedValue({} as never);
  vi.mocked(deepResearchRepository.finish).mockResolvedValue({} as never);
});

describe('what a waiting job asks', () => {
  it('sends the amount and the total the person saw, for this pause', async () => {
    show(paused);
    expect(submit()).toBeDisabled();
    type('2');
    fireEvent.click(submit());

    await waitFor(() =>
      expect(deepResearchRepository.topUp).toHaveBeenCalledWith('job-1', {
        pauseId: 'pause-1',
        revision: 2,
        addMicroUsd: 2_000_000,
        expectedTotalMicroUsd: 11_000_000,
      }),
    );
  });

  it('tells the person when the server refuses, and keeps the form', async () => {
    vi.mocked(deepResearchRepository.topUp).mockRejectedValue(new Error('gone'));
    show(paused);
    type('2');
    fireEvent.click(submit());

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it.each(['0.5', '6', 'abc', ''])('takes no amount outside the range: "%s"', (value) => {
    show(paused);
    type(value);

    expect(submit()).toBeDisabled();
  });

  it('says so when nothing can be added, and still offers to finish', () => {
    show({ ...paused, pause: { ...paused.pause!, topUp: null } });

    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByTestId('deep-research-no-top-up')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /finish/i })).toBeInTheDocument();
  });

  it('finishes only after a yes, naming the pause', async () => {
    show(paused);
    fireEvent.click(screen.getByRole('button', { name: /finish/i }));
    expect(deepResearchRepository.finish).not.toHaveBeenCalled();
    const confirm = screen.getAllByRole('button', { name: /finish/i }).at(-1) as HTMLElement;
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(deepResearchRepository.finish).toHaveBeenCalledWith('job-1', {
        pauseId: 'pause-1',
        revision: 2,
      }),
    );
  });

  it('finishes a running job without naming a pause', async () => {
    show(running);
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /finish/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /finish/i }).at(-1) as HTMLElement);

    await waitFor(() => expect(deepResearchRepository.finish).toHaveBeenCalledWith('job-1', {}));
  });

  it('says it is adding the money while the job takes it', () => {
    show({ ...paused, status: 'EXTENDING' } as DeepResearchPauseJob);

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it.each([
    ['a finished job', { status: 'COMPLETED' }],
    ['a job paid without a limit', { money: undefined }],
    ['a job its owner is cancelling', { status: 'RUNNING', cancelRequested: true }],
    ['a job that has not searched yet', { status: 'RUNNING', queriesUsed: 0 }],
  ])('draws nothing for %s', (_name, over) => {
    const { container } = show({ ...paused, ...over } as DeepResearchPauseJob);

    expect(container).toBeEmptyDOMElement();
  });
});

describe('the pause rules', () => {
  it('asks no money question it cannot read in full', () => {
    expect(
      deepBudgetQuestionOf({ ...paused, pause: { ...paused.pause!, pauseId: undefined } }),
    ).toBeNull();
    expect(
      deepBudgetQuestionOf({
        ...paused,
        pause: { ...paused.pause!, topUp: { minMicroUsd: 5, maxMicroUsd: 1 } },
      })?.topUp,
    ).toBeNull();
    expect(canFinishDeepJob({ ...paused, money: undefined })).toBe(false);
    expect(deepTopUpAmountOf('1', null)).toBeNull();
  });
});
