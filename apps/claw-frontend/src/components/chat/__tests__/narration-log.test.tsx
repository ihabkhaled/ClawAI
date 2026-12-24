import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { NarrationLog } from '@/components/chat/narration-log';
import { Direction } from '@/enums/direction.enum';
import { Locale } from '@/enums/locale.enum';
import { NarrationKind } from '@/enums/narration-kind.enum';
import { LocaleContext } from '@/lib/i18n/locale-context';
import { getDictionary, getTranslation } from '@/lib/i18n/translations';
import type { NarrationEntry } from '@/types/narration.types';
import { getStoredNarration } from '@/utilities/narration.utility';

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key} ${JSON.stringify(params)}`;

const entry = (kind: NarrationKind, extra: Partial<NarrationEntry> = {}): NarrationEntry => ({
  id: `${kind}-${String(Math.random())}`,
  kind,
  at: '2026-09-19T10:00:00.000Z',
  ...extra,
});

describe('NarrationLog', () => {
  // The planner speaks in its own words; everything else is rendered from the
  // kind, so it reads in the user's language.
  it("shows the AI's own sentence verbatim and the rest through i18n", () => {
    render(
      <NarrationLog
        entries={[
          entry(NarrationKind.PLANNED, { text: "You shared a site, so I'll read it first." }),
          entry(NarrationKind.CRAWL_DONE, { params: { count: 14 } }),
          entry(NarrationKind.BACK_TO_AI),
        ]}
        isLive={false}
        t={t}
      />,
    );

    expect(screen.getByText("You shared a site, so I'll read it first.")).toBeInTheDocument();
    expect(screen.getByText('narration.crawlDone {"count":14}')).toBeInTheDocument();
    expect(screen.getByText('narration.backToAi')).toBeInTheDocument();
  });

  // The strategy line names the tier in the reader's language and says what was blocked first.
  it('renders a page-read line with the strategy and what was blocked before it', () => {
    render(
      <NarrationLog
        entries={[
          entry(NarrationKind.PAGE_READ, {
            params: { host: 'shop.example.com', strategy: 'CRAWL4AI', blocked: 'HTTP_PLAIN' },
          }),
          entry(NarrationKind.PAGE_READ, {
            params: { host: 'a.example.com', strategy: 'OFFICIAL_API', blocked: '' },
          }),
        ]}
        isLive={false}
        t={t}
      />,
    );

    expect(
      screen.getByText(
        'narration.pageReadAfter {"host":"shop.example.com","strategy":"narration.strategyCrawl4ai","blocked":"narration.strategyHttpPlain"}',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'narration.pageRead {"host":"a.example.com","strategy":"narration.strategyOfficialApi"}',
      ),
    ).toBeInTheDocument();
  });

  // The planner's thinking is stored with the answer, so the AI's own words
  // survive a refresh - not only a line saying it was thinking.
  it("shows the planner's thinking in the AI's voice", () => {
    render(
      <NarrationLog
        entries={[
          entry(NarrationKind.AI_THOUGHT, {
            text: 'They want the pricing explained, so the site comes first.',
          }),
        ]}
        isLive={false}
        t={t}
      />,
    );

    // The words sit in a per-line span; the voice styling is on the line's block (BidiPlainText).
    const words = screen.getByText('They want the pricing explained, so the site comes first.');
    expect(words.parentElement).toHaveClass('italic');
  });

  // Mixed-direction text (2026-11-29): each work-log line takes its own direction, so an Arabic
  // line that names an English site reads right to left, and an English line stays left to right.
  it('gives each line its own direction', () => {
    render(
      <NarrationLog
        entries={[
          entry(NarrationKind.PLANNED, { text: 'سأقرأ موقع Anthropic أولاً ثم أبحث عن الأسعار' }),
          entry(NarrationKind.PLANNED, { text: 'I will read the pricing page first.' }),
        ]}
        isLive={false}
        t={t}
      />,
    );

    const arabic = screen.getByText('سأقرأ موقع Anthropic أولاً ثم أبحث عن الأسعار');
    const english = screen.getByText('I will read the pricing page first.');
    expect(arabic.parentElement).toHaveAttribute('dir', 'rtl');
    expect(arabic).toHaveAttribute('dir', 'rtl');
    expect(english.parentElement).toHaveAttribute('dir', 'ltr');
  });

  // Open while the turn runs; collapsed once the answer is there, so the log
  // never stands between the reader and the reply.
  it('is open while live and collapsed once the answer is stored', () => {
    const { rerender } = render(
      <NarrationLog entries={[entry(NarrationKind.BACK_TO_AI)]} isLive t={t} />,
    );
    expect(screen.getByTestId('narration-log')).toHaveAttribute('open');

    rerender(<NarrationLog entries={[entry(NarrationKind.BACK_TO_AI)]} isLive={false} t={t} />);
    expect(screen.getByTestId('narration-log')).not.toHaveAttribute('open');
  });

  // The research counters name languages and pick plural forms in the reader's
  // language, which comes from the locale provider, not from `t`.
  it("names searched languages in the provider's locale", () => {
    const de = (key: string, params?: Record<string, string | number>): string =>
      getTranslation(Locale.DE, key, params);
    render(
      <LocaleContext.Provider
        value={{
          locale: Locale.DE,
          dir: Direction.LTR,
          dictionary: getDictionary(Locale.DE),
          setLocale: () => undefined,
        }}
      >
        <NarrationLog
          entries={[
            entry(NarrationKind.SEARCH_STARTED, {
              params: { query: 'q', queries: 4, languages: 'en, es' },
            }),
          ]}
          isLive={false}
          t={de}
        />
      </LocaleContext.Provider>,
    );

    expect(
      screen.getByText('Recherchiere 4 Suchanfragen auf Englisch und Spanisch'),
    ).toBeInTheDocument();
  });

  // ADR-275: every surface draws this component, so a stored platform-page line is checked here once, in a
  // left-to-right and a right-to-left language.
  it.each([
    [
      Locale.EN,
      'ltr',
      'Could not read the link from reddit.com: the site is limiting requests right now. Try again later',
    ],
    [
      Locale.AR,
      'rtl',
      'تعذّرت قراءة الرابط من reddit.com: يقيّد الموقع عدد الطلبات حالياً. حاول مرة أخرى لاحقاً',
    ],
  ])('says why a stored link could not be read, in %s', (locale, direction, words) => {
    const stored = getStoredNarration({
      narration: [
        entry(NarrationKind.MEDIA_LINK_FAILED, {
          params: {
            code: 'BLOCKED_BY_PLATFORM',
            host: 'reddit.com',
            blockedReason: 'rate-limited',
          },
        }),
      ],
    });

    render(
      <NarrationLog
        entries={stored}
        isLive={false}
        t={(key, params) => getTranslation(locale, key, params)}
      />,
    );

    expect(screen.getByText(words)).toHaveAttribute('dir', direction);
  });

  it('renders nothing for an answer that had no work log', () => {
    const { container } = render(<NarrationLog entries={[]} isLive={false} t={t} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('getStoredNarration', () => {
  it('reads the log stored on an answer', () => {
    const stored = [entry(NarrationKind.AI_THINKING, { params: { model: 'glm-5.2' } })];
    expect(getStoredNarration({ narration: stored })).toEqual(stored);
  });

  // Metadata is untyped JSON, and answers stored before this existed have none.
  it('tolerates missing or malformed metadata', () => {
    expect(getStoredNarration(null)).toEqual([]);
    expect(getStoredNarration({})).toEqual([]);
    expect(getStoredNarration({ narration: 'nope' })).toEqual([]);
    expect(getStoredNarration({ narration: [{ id: 'x', kind: 'unknown' }] })).toEqual([]);
  });
});

describe('NarrationLog step count', () => {
  it('counts two or more lines and never reads "1 steps"', () => {
    const one = [entry(NarrationKind.BACK_TO_AI)];
    const { rerender } = render(<NarrationLog entries={one} isLive={false} t={t} />);
    expect(screen.queryByText(/narration\.stepCount/u)).toBeNull();

    rerender(
      <NarrationLog entries={[...one, entry(NarrationKind.BACK_TO_AI)]} isLive={false} t={t} />,
    );
    expect(screen.getByText('narration.stepCount {"count":2}')).toBeInTheDocument();
  });
});
