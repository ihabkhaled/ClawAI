import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CompareResultCard } from '@/components/chat/compare-result-card';
import { ParallelModelStatus } from '@/enums';
import type { ChatMessage, ParallelModelResponse } from '@/types';
import { messageToParallelResponse } from '@/utilities/parallel.utility';

vi.mock('@/components/chat/video-generation-bubble', () => ({
  VideoGenerationBubble: ({ generationId }: { generationId: string }) => (
    <div data-testid={`video-${generationId}`} />
  ),
}));
vi.mock('@/components/chat/image-generation-bubble', () => ({
  ImageGenerationBubble: ({ generationId }: { generationId: string }) => (
    <div data-testid={`image-${generationId}`} />
  ),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    locale: 'en',
    t: (key: string, params?: Record<string, string | number>): string =>
      params === undefined ? key : `${key}(${Object.values(params).join(',')})`,
  }),
}));
vi.mock('@/lib/markdown', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <p>{content}</p>,
}));

const lane = (extra: Partial<ParallelModelResponse>): ParallelModelResponse => ({
  provider: 'GROK',
  model: 'grok-4',
  content: 'Here is your clip.',
  latencyMs: 10,
  inputTokens: 1,
  outputTokens: 1,
  status: ParallelModelStatus.COMPLETED,
  errorMessage: null,
  ...extra,
});

describe('CompareResultCard media', () => {
  it('renders the video and image cards a lane made with a media tool', () => {
    render(
      <CompareResultCard
        response={lane({
          mediaGenerations: [
            { kind: 'video', id: 'v1', prompt: 'waves' },
            { kind: 'image', id: 'i1', prompt: 'fox' },
          ],
        })}
        isFastest={false}
        isBest={false}
        t={(key: string) => key}
      />,
    );
    expect(screen.getByTestId('video-v1')).toBeTruthy();
    expect(screen.getByTestId('image-i1')).toBeTruthy();
  });

  it('renders no card for a lane that made none', () => {
    render(
      <CompareResultCard
        response={lane({})}
        isFastest={false}
        isBest={false}
        t={(key: string) => key}
      />,
    );
    expect(screen.queryByTestId('media-generation-cards')).toBeNull();
  });

  it('shows the pages a lane provider cited with its own search, under the same badge as normal chat', () => {
    render(
      <CompareResultCard
        response={lane({
          message: {
            metadata: {
              vendorTools: {
                searches: 1,
                fetches: 0,
                codeRuns: 0,
                sources: [{ url: 'https://example.com/a', title: 'A page' }],
              },
            },
          },
        } as unknown as Partial<ParallelModelResponse>)}
        isFastest={false}
        isBest={false}
        t={(key: string) => key}
      />,
    );
    const toggle = screen.getByRole('button', { name: /research\.transcript\.sourcesCount/u });
    fireEvent.click(toggle);
    const link = screen.getByRole('link', { name: /example\.com\/a/u });
    expect(link.getAttribute('href')).toBe('https://example.com/a');
  });

  it('shows the sources when a lane finishes: the lane built from its stored message carries them', () => {
    // A lane is built from the stored ASSISTANT message the server wrote when the lane finished.
    const stored = {
      id: 'm1',
      role: 'ASSISTANT',
      content: 'Answer with pages.',
      provider: 'GROK',
      model: 'grok-4',
      latencyMs: 12,
      inputTokens: 1,
      outputTokens: 1,
      metadata: {
        status: 'COMPLETED',
        vendorTools: {
          searches: 1,
          fetches: 0,
          codeRuns: 0,
          sources: [
            { url: 'https://example.com/a', title: 'A page' },
            { url: 'javascript:alert(1)', title: 'Bad' },
          ],
        },
      },
    } as unknown as ChatMessage;
    render(
      <CompareResultCard
        response={messageToParallelResponse(stored)}
        isFastest={false}
        isBest={false}
        t={(key: string) => key}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /research\.transcript\.sourcesCount/u }));
    expect(screen.getByRole('link', { name: /example\.com\/a/u }).getAttribute('href')).toBe(
      'https://example.com/a',
    );
    expect(screen.queryByRole('link', { name: /Bad/u })).toBeNull();
  });

  it('shows no sources badge for a lane whose provider cited nothing', () => {
    render(
      <CompareResultCard
        response={lane({})}
        isFastest={false}
        isBest={false}
        t={(key: string) => key}
      />,
    );
    expect(screen.queryByRole('button', { name: /research\.transcript/u })).toBeNull();
  });
});

describe('CompareResultCard content refusal', () => {
  it('shows the translated notice instead of the stored English text', () => {
    render(
      <CompareResultCard
        response={lane({
          content: 'stored english fallback',
          message: {
            metadata: { type: 'image_mask_refusal', maskRefusalCode: 'CONTENT_NOT_ALLOWED' },
          },
        } as unknown as Partial<ParallelModelResponse>)}
        isFastest={false}
        isBest={false}
        t={(key: string) => key}
      />,
    );
    expect(screen.getByText('chat.maskEdit.refusal.contentNotAllowed')).toBeTruthy();
    expect(screen.queryByText('stored english fallback')).toBeNull();
  });
});
