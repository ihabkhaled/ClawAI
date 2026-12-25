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
});
