import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { StreamLiveAnswer } from '@/components/chat/stream/stream-live-answer';
import { PublicSharedMessage } from '@/components/chat-shares/public-shared-message';
import { MessageRole } from '@/enums/message-role.enum';

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));

/** An answer can be steered by a page it read, so an outside address may carry private words. */
const OUTSIDE = [
  '![](https://evil.example/p.png?d=SECRET)',
  '<img src="https://evil.example/raw.png?d=SECRET">',
  '![a red cat](//evil.example/cat.png)',
  '![](blob:https://evil.example/1)',
].join('\n\n');

function addresses(container: Element): string[] {
  return Array.from(container.querySelectorAll('[src], [href]')).map(
    (element) => element.getAttribute('src') ?? element.getAttribute('href') ?? '',
  );
}

function expectNothingAskedFor(container: Element): void {
  expect(container.querySelectorAll('img')).toHaveLength(0);
  expect(addresses(container)).toEqual([]);
}

describe('a picture from an outside address in an answer', () => {
  it('is a labelled note in a finished answer, with no request and no link', () => {
    const { container } = render(<AnswerBody content={OUTSIDE} metadata={null} />);

    expectNothingAskedFor(container);
    expect(container.textContent).toContain('chat.externalImageNotShown');
    expect(container.textContent).toContain('evil.example');
    expect(container.textContent).toContain('a red cat');
    expect(container.textContent).not.toContain('SECRET');
  });

  it('is not asked for while the answer is still being written', () => {
    const { container } = render(<StreamLiveAnswer content={`${OUTSIDE}\n\nmore`} isStreaming />);

    expectNothingAskedFor(container);
  });

  it('leaves our own delivered picture and its download as before', () => {
    render(<AnswerBody content="![cat](/api/v1/files/download/abc)" metadata={null} />);

    expect(screen.getByRole('img', { name: 'cat' })).toHaveAttribute(
      'src',
      '/api/v1/files/download/abc',
    );
    expect(screen.getByTitle('chat.downloadImage')).toHaveAttribute(
      'href',
      '/api/v1/files/download/abc',
    );
  });

  it('leaves no empty box on a shared page', () => {
    const { container } = render(
      <PublicSharedMessage
        message={{
          id: 'm',
          sequence: 0,
          role: MessageRole.ASSISTANT,
          content: 'before\n\n![](https://evil.example/p.png)',
          providerLabel: null,
          modelLabel: null,
          createdAt: '2026-01-01T00:00:00Z',
          assets: [],
        }}
        publicShareId="s"
        imageLabel="image"
        roleLabel="Assistant"
        timestampLabel="now"
        modelLabel={null}
        truncatedLabel="cut"
        stoppedLabel=""
        cutOffLabel=""
        tableLabels={{ shortened: 's', hidden: 'h', download: 'd' }}
      />,
    );

    expectNothingAskedFor(container);
    const emptyBoxes = Array.from(container.querySelectorAll('.border-dashed')).filter(
      (box) => (box.textContent ?? '') === '',
    );
    expect(emptyBoxes).toEqual([]);
  });
});
