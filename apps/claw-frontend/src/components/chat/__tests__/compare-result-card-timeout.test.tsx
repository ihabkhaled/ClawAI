import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CompareResultCard } from '@/components/chat/compare-result-card';
import { ParallelModelStatus } from '@/enums';
import type { ParallelModelResponse } from '@/types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));
vi.mock('@/hooks/use-display-locale', () => ({ useDisplayLocale: () => 'en' }));
vi.mock('@/components/chat/media-generation-cards', () => ({
  MediaGenerationCards: () => <div data-testid="media-cards" />,
}));

const lane: ParallelModelResponse = {
  provider: 'GEMINI',
  model: 'gemini-x',
  content: 'Generation stopped at your request.',
  latencyMs: 1000,
  inputTokens: null,
  outputTokens: null,
  status: ParallelModelStatus.TIMEOUT,
  errorMessage: 'Model execution timed out after 1000ms',
  mediaGenerations: [{ kind: 'image', id: 'gen-1', status: 'completed', prompt: 'p' }],
};

describe('CompareResultCard, a lane that ran out of time', () => {
  it('says so in the app language instead of the stored server text, and keeps its card', () => {
    render(<CompareResultCard response={lane} isFastest={false} isBest={false} t={(key) => key} />);
    expect(screen.getByText('compare.timeoutNotice')).toBeInTheDocument();
    expect(screen.queryByText('Generation stopped at your request.')).not.toBeInTheDocument();
    expect(screen.getByTestId('media-cards')).toBeInTheDocument();
  });

  it('shows a picture lane as its card, without the server placeholder', () => {
    const picture: ParallelModelResponse = {
      ...lane,
      provider: 'IMAGE_GEMINI',
      content: 'Generating image\u2026',
      status: ParallelModelStatus.COMPLETED,
      errorMessage: null,
    };
    render(<CompareResultCard response={picture} isFastest={false} isBest={false} t={(k) => k} />);
    expect(screen.getByTestId('media-cards')).toBeInTheDocument();
    expect(screen.queryByText('Generating image\u2026')).not.toBeInTheDocument();
    expect(screen.queryByText('compare.noContent')).not.toBeInTheDocument();
  });
});
