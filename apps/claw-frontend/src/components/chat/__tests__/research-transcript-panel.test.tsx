import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ResearchTranscriptPanel } from '@/components/chat/research-transcript-panel';
import type { ResearchTranscript } from '@/types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    locale: 'en',
    t: (key: string, params?: Record<string, string | number>): string => {
      if (params === undefined) {
        return key;
      }
      const suffix = Object.entries(params)
        .map(([k, v]) => `${k}=${String(v)}`)
        .join(',');
      return `${key}(${suffix})`;
    },
  }),
}));

const populatedTranscript: ResearchTranscript = {
  searchRequestCount: 2,
  fetchRequestCount: 2,
  pagesRead: 1,
  linksFound: 2,
  sources: [
    {
      title: 'Anthropic launches new model',
      url: 'https://example.com/news/1',
      snippet: 'Anthropic announced its new model with improved reasoning.',
      score: 0.92,
      latencyMs: 410,
      extracted: 'Full article text goes here.',
    },
    {
      title: '',
      url: 'https://example.com/news/2',
      snippet: 'Second source snippet.',
    },
  ],
};

const emptyTranscript: ResearchTranscript = { sources: [] };

describe('ResearchTranscriptPanel', () => {
  it('renders nothing when there are no sources', () => {
    const { container } = render(<ResearchTranscriptPanel transcript={emptyTranscript} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders a collapsed summary reporting PAGES READ, not links found', () => {
    render(<ResearchTranscriptPanel transcript={populatedTranscript} />);

    const toggle = screen.getByRole('button', { name: /research\.transcript\.pagesRead/ });
    expect(toggle).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('research.transcript.searchRequests(count=2)')).toBeInTheDocument();
    expect(screen.getByText('research.transcript.fetchRequests(count=2)')).toBeInTheDocument();
    // Two links were found and one page was read. The badge used to report a
    // single number over the deduped MIX of both.
    expect(screen.getByText('research.transcript.linksFound(count=2)')).toBeInTheDocument();

    // Source list is hidden when collapsed.
    expect(screen.queryByText('Anthropic launches new model')).not.toBeInTheDocument();
  });

  it('toggles the source list open when clicked', () => {
    render(<ResearchTranscriptPanel transcript={populatedTranscript} />);

    const toggle = screen.getByRole('button', { name: /research\.transcript\.pagesRead/ });
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Anthropic launches new model')).toBeInTheDocument();
    expect(
      screen.getByText('Anthropic announced its new model with improved reasoning.'),
    ).toBeInTheDocument();
    // Falls back to url when title is empty (appears in both the title span
    // and the link; we just assert that at least one occurrence exists).
    expect(screen.getAllByText('https://example.com/news/2').length).toBeGreaterThan(0);
  });

  it('reads each source in its own direction, and addresses left to right', () => {
    const arabic: ResearchTranscript = {
      sources: [
        {
          title: 'إطلاق نموذج جديد من الشركة',
          url: 'https://example.com/ar/1',
          snippet: 'أعلنت الشركة عن نموذجها الجديد.',
          extracted: 'النص الكامل للمقال.',
        },
        { title: '', url: 'https://example.com/ar/2', snippet: '' },
      ],
    };
    render(<ResearchTranscriptPanel transcript={arabic} />);
    fireEvent.click(screen.getByRole('button'));

    expect(screen.getByText('إطلاق نموذج جديد من الشركة')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('أعلنت الشركة عن نموذجها الجديد.')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('النص الكامل للمقال.')).toHaveAttribute('dir', 'rtl');
    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveAttribute('dir', 'ltr');
    }
    // No title: the address stands in for it and is still read left to right.
    const [stand] = screen
      .getAllByText('https://example.com/ar/2')
      .filter((node) => node.tagName === 'SPAN');
    expect(stand).toHaveAttribute('dir', 'ltr');
  });

  it('gives every line of a snippet and of the extracted text its own direction', () => {
    const mixed: ResearchTranscript = {
      sources: [
        {
          title: 'Claude الإصدار الجديد',
          url: 'https://example.com/mixed/1',
          snippet: 'The model was released today.\nأعلنت الشركة عن النموذج الجديد اليوم.',
          extracted: 'First paragraph in English.\nالفقرة الثانية بالعربية.',
        },
      ],
    };
    render(<ResearchTranscriptPanel transcript={mixed} />);
    fireEvent.click(screen.getByRole('button'));

    expect(screen.getByText('The model was released today.')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('أعلنت الشركة عن النموذج الجديد اليوم.')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('First paragraph in English.')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('الفقرة الثانية بالعربية.')).toHaveAttribute('dir', 'rtl');
    // The title mixes a Latin name into Arabic words: the Arabic letters decide.
    expect(screen.getByText('Claude الإصدار الجديد')).toHaveAttribute('dir', 'rtl');
  });

  it('never leaves a rendered block on a bare dir="auto"', () => {
    const { container } = render(<ResearchTranscriptPanel transcript={populatedTranscript} />);
    fireEvent.click(screen.getByRole('button', { name: /research\.transcript\.pagesRead/ }));

    expect(container.querySelector('[dir="auto"]')).toBeNull();
  });

  it('renders score and latency when provided', () => {
    render(<ResearchTranscriptPanel transcript={populatedTranscript} />);
    fireEvent.click(screen.getByRole('button', { name: /research\.transcript\.pagesRead/ }));

    expect(screen.getByText('92%')).toBeInTheDocument();
    expect(screen.getByText('410ms')).toBeInTheDocument();
  });

  it('falls back to a neutral count on a message written before the counts existed', () => {
    // We genuinely do not know how many of these were read. Inventing the
    // stronger claim retroactively is the defect this replaces.
    const legacy: ResearchTranscript = {
      sources: populatedTranscript.sources,
    };
    render(<ResearchTranscriptPanel transcript={legacy} />);

    expect(
      screen.getByRole('button', { name: /research\.transcript\.sourcesCount/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/research\.transcript\.pagesRead/)).not.toBeInTheDocument();
  });

  it('hides the request badges entirely on a legacy message rather than showing zeros', () => {
    // They were hardcoded zeros, so the panel rendered "0 searches / 0 fetches"
    // directly under a source count. A missing badge is honest; a zero is not.
    const legacy: ResearchTranscript = { sources: populatedTranscript.sources };
    render(<ResearchTranscriptPanel transcript={legacy} />);

    expect(screen.queryByText(/research\.transcript\.searchRequests/)).not.toBeInTheDocument();
    expect(screen.queryByText(/research\.transcript\.fetchRequests/)).not.toBeInTheDocument();
  });

  it('reports zero pages read when nothing was actually opened', () => {
    // The exact reported contradiction: four links discovered, none read.
    const nothingRead: ResearchTranscript = {
      ...populatedTranscript,
      pagesRead: 0,
      linksFound: 4,
    };
    render(<ResearchTranscriptPanel transcript={nothingRead} />);

    expect(
      screen.getByRole('button', { name: /research\.transcript\.pagesRead\(count=0\)/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('research.transcript.linksFound(count=4)')).toBeInTheDocument();
  });

  it('draws an address that is not http or https as plain text, never as a link', () => {
    render(
      <ResearchTranscriptPanel
        transcript={{
          sources: [{ title: 'Odd', url: 'javascript:alert(1)', snippet: '' }],
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('javascript:alert(1)')).toBeTruthy();
  });
});
