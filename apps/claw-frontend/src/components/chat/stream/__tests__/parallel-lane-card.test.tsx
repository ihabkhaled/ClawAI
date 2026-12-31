import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ParallelLaneCard } from '@/components/chat/stream/parallel-lane-card';
import { AiStreamProgressConfidence, AiStreamStage } from '@/enums';
import type { ParallelLaneCardProps } from '@/types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));
vi.mock('@/components/chat/stream/stream-live-answer', () => ({
  StreamLiveAnswer: () => <div />,
}));

function lane(generatedTokens: number): NonNullable<ParallelLaneCardProps['lane']> {
  return {
    stage: AiStreamStage.WAITING_FIRST_TOKEN,
    content: '',
    reasoning: '',
    isStreaming: true,
    metrics: {
      elapsedMs: 900,
      generatedTokens,
      progressPercent: 30,
      progressConfidence: AiStreamProgressConfidence.STAGE_BASED,
    },
  } as NonNullable<ParallelLaneCardProps['lane']>;
}

describe('ParallelLaneCard', () => {
  it('claims no token count and no missing cost before anything is written', () => {
    render(<ParallelLaneCard provider="GEMINI" model="models/gemini-x" lane={lane(0)} />);

    expect(screen.getByText('gemini-x')).toBeInTheDocument();
    expect(screen.queryByTitle('chat.stream.tokens')).not.toBeInTheDocument();
    expect(screen.queryByTitle('chat.stream.cost')).not.toBeInTheDocument();
  });

  it('shows the count once tokens arrive', () => {
    render(<ParallelLaneCard provider="GEMINI" model="gemini-x" lane={lane(12)} />);

    expect(screen.getByTitle('chat.stream.tokens')).toHaveTextContent('12');
  });

  it('shows no cost line when usage arrived without a price', () => {
    const usageOnly = { ...lane(12), usage: { totalTokens: 40, costAvailable: false } };
    render(<ParallelLaneCard provider="GEMINI" model="gemini-x" lane={usageOnly} />);

    expect(screen.getByTitle('chat.stream.tokens')).toHaveTextContent('40');
    expect(screen.queryByTitle('chat.stream.cost')).not.toBeInTheDocument();
  });

  it('keeps the estimate when usage has no price of its own', () => {
    const base = lane(12);
    const estimated = {
      ...base,
      metrics: { ...base.metrics, estimatedCostUsd: 0.002 },
      usage: { totalTokens: 40, costAvailable: false },
    } as NonNullable<ParallelLaneCardProps['lane']>;
    render(<ParallelLaneCard provider="GEMINI" model="gemini-x" lane={estimated} />);

    expect(screen.getByTitle('chat.stream.cost')).toHaveTextContent('$0.0020');
  });

  it('wraps a long model id instead of cutting it off', () => {
    render(<ParallelLaneCard provider="HF" model="deepseek-v4.1-flash-1214" lane={undefined} />);

    expect(screen.getByText('deepseek-v4.1-flash-1214')).not.toHaveClass('truncate');
  });
});
