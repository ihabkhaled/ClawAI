import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { StreamLiveAnswer } from '@/components/chat/stream/stream-live-answer';
import { LIVE_ANSWER_TAIL_MARKDOWN_MAX_CHARS } from '@/constants/answer-body.constants';
import type * as MarkdownModule from '@/lib/markdown';

const parsed: string[] = [];

vi.mock('@/lib/markdown', async (importOriginal) => {
  const original = await importOriginal<typeof MarkdownModule>();
  const { memo } = await import('react');
  const Real = original.MarkdownRenderer;
  // The same memo rule as the real renderer (its text), counting the parses.
  const Counting = memo(function Counting({ content }: { content: string }) {
    parsed.push(content);
    return <Real content={content} />;
  });
  return { MarkdownRenderer: Counting };
});

describe('StreamLiveAnswer', () => {
  it('renders nothing before the first text', () => {
    const { container } = render(<StreamLiveAnswer content="" isStreaming />);
    expect(container).toBeEmptyDOMElement();
  });

  it('draws markdown while the answer is written', () => {
    render(<StreamLiveAnswer content={'## Head\n\n| a | b |\n| - | - |\n| 1 | 2 |'} isStreaming />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Head');
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('parses a finished block once and only reads the tail again', () => {
    parsed.length = 0;
    const view = render(<StreamLiveAnswer content={'First block.\n\nSec'} isStreaming />);
    view.rerender(<StreamLiveAnswer content={'First block.\n\nSecond bl'} isStreaming />);
    view.rerender(<StreamLiveAnswer content={'First block.\n\nSecond block.'} isStreaming />);
    expect(parsed.filter((text) => text === 'First block.')).toHaveLength(1);
    expect(parsed.at(-1)).toBe('Second block.');
  });

  it('gives each block its own direction', () => {
    render(
      <StreamLiveAnswer
        content={'هذا هو الجواب مع Claude في الوسط.\n\nThis part is English.'}
        isStreaming
      />,
    );
    expect(screen.getByText(/هذا هو الجواب/)).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('This part is English.')).toHaveAttribute('dir', 'ltr');
  });

  it('shows an over-long unfinished block as plain text instead of parsing it', () => {
    parsed.length = 0;
    const long = 'word '.repeat(LIVE_ANSWER_TAIL_MARKDOWN_MAX_CHARS / 4);
    render(<StreamLiveAnswer content={long} isStreaming />);
    expect(parsed).toEqual([]);
    expect(screen.getByTestId('live-answer').textContent).toContain('word word');
  });

  it('shows the cursor only while streaming', () => {
    const view = render(<StreamLiveAnswer content="text" isStreaming />);
    expect(screen.getByTestId('live-answer').className).toContain('after:animate-pulse');
    view.rerender(<StreamLiveAnswer content="text" isStreaming={false} />);
    expect(screen.getByTestId('live-answer').className).not.toContain('after:animate-pulse');
  });
});
