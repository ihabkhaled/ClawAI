import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { CompareResultCard } from '@/components/chat/compare-result-card';
import { RepairResultCard } from '@/components/chat/repair-result-card';
import { ParallelModelStatus, RepairType } from '@/enums';
import { MediaGenerationKind } from '@/enums/media-generation-kind.enum';

vi.mock('@/components/chat/delivered-files', () => ({
  DeliveredFiles: ({ files }: { files: { fileId: string }[] }) => (
    <div data-testid="files">{files.map((file) => file.fileId).join(',')}</div>
  ),
}));
vi.mock('@/components/chat/media-generation-cards', () => ({
  MediaGenerationCards: ({ items }: { items: { id: string }[] }) =>
    items.length === 0 ? null : <div data-testid="media">{items.map((i) => i.id).join(',')}</div>,
}));
vi.mock('@/components/chat/research-transcript-panel', () => ({
  ResearchTranscriptPanel: ({ transcript }: { transcript: { sources: { url: string }[] } }) => (
    <div data-testid="sources">{transcript.sources.map((s) => s.url).join(',')}</div>
  ),
}));
vi.mock('@/components/chat/answer-body/picture-cards', () => ({
  PictureCards: ({ message }: { message: { id: string } }) => (
    <div data-testid="pictures">{message.id}</div>
  ),
}));
vi.mock('@/components/chat/attachments/attachment-delivery-chip', () => ({
  AttachmentDeliveryChip: () => null,
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const t = (key: string): string => key;

const STORED = {
  citations: [{ index: 1, url: 'https://example.com/a', title: 'A' }],
  deliveredFileIds: ['file-1'],
  mediaGenerations: [{ kind: MediaGenerationKind.IMAGE, id: 'img-1', prompt: 'p' }],
  researchTranscript: { sources: [{ url: 'https://example.com/a', title: 'A', snippet: '' }] },
};

const TABLE = '| Model | Score |\n| --- | --- |\n| A | 1 |';

const LANE = {
  provider: 'GEMINI',
  model: 'gemini-x',
  latencyMs: 10,
  inputTokens: 1,
  outputTokens: 1,
  status: ParallelModelStatus.COMPLETED,
  errorMessage: null,
};

function laneWith(metadata: Record<string, unknown>, content: string) {
  return { ...LANE, content, message: { id: 'm-1', metadata } as never };
}

describe('AnswerBody', () => {
  it('shows files, text with citation links, media and sources in that order', () => {
    const { container } = render(<AnswerBody content="See [1]." metadata={STORED} />);
    const text = container.textContent ?? '';
    expect(screen.getByTestId('files')).toHaveTextContent('file-1');
    expect(screen.getByRole('link', { name: /example\.com/ })).toHaveAttribute(
      'href',
      'https://example.com/a',
    );
    expect(screen.getByTestId('media')).toHaveTextContent('img-1');
    expect(screen.getByTestId('sources')).toHaveTextContent('https://example.com/a');
    expect(text.indexOf('file-1')).toBeLessThan(text.indexOf('See'));
    expect(text.indexOf('See')).toBeLessThan(text.indexOf('img-1'));
  });

  it('draws nothing extra for missing or malformed metadata', () => {
    for (const metadata of [undefined, null, 'x', { citations: 'no', deliveredFileIds: 7 }]) {
      const view = render(<AnswerBody content="hello" metadata={metadata} />);
      expect(screen.getByText('hello')).toBeInTheDocument();
      expect(screen.queryByTestId('files')).toBeNull();
      expect(screen.queryByTestId('media')).toBeNull();
      expect(screen.queryByTestId('sources')).toBeNull();
      view.unmount();
    }
  });

  it('shows no text for a null text slot but keeps the media', () => {
    render(<AnswerBody content="hidden" metadata={STORED} textSlot={null} />);
    expect(screen.queryByText('hidden')).toBeNull();
    expect(screen.getByTestId('media')).toBeInTheDocument();
  });

  it('keeps script and event handlers out of a stored answer', () => {
    const { container } = render(
      <AnswerBody content="<img src=x onerror=alert(1)><script>alert(2)</script>ok" />,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.innerHTML).not.toContain('onerror');
  });
});

describe('the surfaces that used to lose parts of an answer', () => {
  it('a Compare lane shows its citations, sources, files and media', () => {
    render(
      <CompareResultCard
        response={laneWith(STORED, 'See [1].')}
        isFastest={false}
        isBest={false}
        t={t}
      />,
    );
    expect(screen.getByRole('link', { name: /example\.com/ })).toBeInTheDocument();
    expect(screen.getByTestId('sources')).toBeInTheDocument();
    expect(screen.getByTestId('files')).toHaveTextContent('file-1');
    expect(screen.getByTestId('media')).toHaveTextContent('img-1');
    expect(screen.getByTestId('pictures')).toHaveTextContent('m-1');
  });

  it('a Compare lane still shows the provider search pages', () => {
    render(
      <CompareResultCard
        response={laneWith(
          { vendorTools: { sources: [{ url: 'https://vendor.example/p', title: 'P' }] } },
          'answer',
        )}
        isFastest={false}
        isBest={false}
        t={t}
      />,
    );
    expect(screen.getByTestId('sources')).toHaveTextContent('https://vendor.example/p');
  });

  it('a lab card draws a table as a table, not as pipes', () => {
    const { container } = render(
      <RepairResultCard
        result={{
          content: TABLE,
          metadata: {
            repaired: true,
            repairTypes: [RepairType.FORMAT],
            repairProvider: 'GEMINI',
            repairModel: 'gemini-x',
          },
        }}
        onViewInThread={() => undefined}
        t={t}
      />,
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(container.textContent).not.toContain('| --- |');
  });
});
