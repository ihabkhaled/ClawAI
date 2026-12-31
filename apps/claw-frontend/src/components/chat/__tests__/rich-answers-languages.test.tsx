/**
 * Rich answers in every language: seven cases (L1 to L7) for every
 * `fixtures/rich-answers/<locale>.json`, drawn by the real components with that locale's real
 * dictionary. Run all: `npx vitest run rich-answers-languages`. One locale:
 * `npx vitest run rich-answers-languages -t "\[de\]"`.
 *
 * FIXTURE README (copy `en.json`, keep every key and array length, translate the strings):
 *   long      { heading, intro, bullets[3], code, table { header[3], rows[2][3] }, closing }
 *   charts    { unit, bar, hbar, donut, line }; each chart { title, labels[3] },
 *             donut and line also { note }. `unit` is at most 12 characters, a label at most 60.
 *             The numbers live in the test: 40, 25.5, 9.
 *   questions { intro, items[3] { question, options[3] }, description, otherAnswer, note }
 *             (`description` explains the first option of the first question)
 *   files     { pdfName, sheetName, audioPrompt, answer }   (names end in .pdf and .xlsx)
 *   replies   { first, second }
 *   reasoning string
 *   thoughtFor { "1", "2", "5", "11" }: the exact line the UI must show for that many seconds,
 *             written with correct plural grammar (Latin digits). A mismatch is a finding.
 *
 * Rules the cases rely on:
 *   - plain text, no markdown syntax (the test builds the markdown);
 *   - Latin digits only, never Arabic-Indic, Persian, Devanagari or Thai digits;
 *   - for ar and fa every string outside `long.code` and the file extensions starts with a letter
 *     of that script, except `long.table.rows[*][0]`, which is a Latin technical term;
 *   - in every locale keep Latin technical terms in the table rows (and anywhere natural);
 *   - strings within one list (labels, options) differ from each other.
 *
 * jsdom has no layout: these cases prove the `dir` attributes, texts and payloads, not how the
 * bidirectional text is painted, wrapped or mirrored on screen.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { ChatLimitNoticeCard } from '@/components/chat/chat-limit-notice-card';
import { MessageReasoningPanel } from '@/components/chat/message-reasoning-panel';
import { ParallelMessageGroup } from '@/components/chat/parallel-message-group';
import { QuestionPanel } from '@/components/chat/questions/question-panel';
import { StreamLiveAnswer } from '@/components/chat/stream/stream-live-answer';
import { MessageRole } from '@/enums';
import { ApiErrorCode } from '@/enums/api-error-code.enum';
import { AudioGenerationStatus } from '@/enums/audio-generation-status.enum';
import { Locale } from '@/enums/locale.enum';
import { LocaleProvider } from '@/lib/i18n/locale-context';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import { useTranslation } from '@/lib/i18n/use-translation';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { ChatMessage } from '@/types';
import { shortAxisLabel } from '@/utilities/answer-chart.utility';
import { resolveChatLimitNoticeFromCode } from '@/utilities/chat-limit-notice.utility';
import { findOpenQuestionSet } from '@/utilities/question-set.utility';

const mocks = vi.hoisted(() => ({
  files: new Map<string, { filename: string; mimeType: string }>(),
  open: vi.fn(),
  save: vi.fn(),
}));

// Only the data boundaries are replaced; every component and every word is the real one.
vi.mock('@/hooks/files/use-attachment-file-meta', () => ({
  useAttachmentFileMeta: (fileId: string) => ({
    file: { ...mocks.files.get(fileId), sizeBytes: 10 },
    isLoading: false,
    isError: false,
  }),
}));
vi.mock('@/hooks/files/use-archive-entries', () => ({
  useArchiveEntries: () => ({ listing: { isArchive: false }, isLoading: false }),
}));
vi.mock('@/utilities/download-blob.utility', () => ({
  openBlobInNewTab: mocks.open,
  triggerBrowserDownload: mocks.save,
}));
vi.mock('@/hooks/chat/use-audio-generation-state', () => ({
  useAudioGenerationState: () => ({
    generation: {
      id: 'aud-1',
      status: AudioGenerationStatus.COMPLETED,
      provider: 'GEMINI',
      model: 'gemini-tts',
      kind: 'SPEECH',
      durationSec: 65,
      mimeType: 'audio/mpeg',
      supersededById: null,
      asset: { id: 'a', url: '/a', downloadUrl: '/a', mimeType: 'audio/mpeg', sizeBytes: 10 },
    },
    isStatusUnknown: false,
    handleRetry: vi.fn(),
  }),
}));
vi.mock('@/hooks/chat/use-authenticated-video', () => ({
  useAuthenticatedVideo: () => ({ blobUrl: 'blob:audio', failed: false }),
}));
vi.mock('@/hooks/credit/use-credit-wallet', () => ({
  useCreditWallet: () => ({
    wallet: {
      meteringEnabled: true,
      adminBypass: false,
      grantResetsAt: '2099-01-15T12:00:00.000Z',
      freeAllowance: null,
    },
  }),
}));
vi.mock('@/hooks/credit/use-credit-continues-past-limit', () => ({
  useCreditContinuesPastLimit: () => false,
}));

type Chart = { title: string; labels: string[]; note?: string };
type Fixture = {
  long: {
    heading: string;
    intro: string;
    bullets: string[];
    code: string;
    table: { header: string[]; rows: string[][] };
    closing: string;
  };
  charts: { unit: string; bar: Chart; hbar: Chart; donut: Chart; line: Chart };
  questions: {
    intro: string;
    items: { question: string; options: string[] }[];
    description: string;
    otherAnswer: string;
    note: string;
  };
  files: { pdfName: string; sheetName: string; audioPrompt: string; answer: string };
  replies: { first: string; second: string };
  reasoning: string;
  thoughtFor: Record<string, string>;
};

const FIXTURES = Object.entries(
  import.meta.glob<Fixture>('./fixtures/rich-answers/*.json', { eager: true, import: 'default' }),
).map(([path, fixture]) => ({
  locale: path.replaceAll(/^.*\/|\.json$/gu, '') as Locale,
  fixture,
}));

const RTL_LOCALES: readonly Locale[] = [Locale.AR, Locale.FA];
const RTL_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const RTL_STOP: Partial<Record<Locale, string>> = { [Locale.AR]: '\u060C', [Locale.FA]: '\u061F' };
const NATIVE_DIGIT = /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u0E50-\u0E59\uFF10-\uFF19]/u;
const VALUES = [40, 25.5, 9];
/** Latin words no translation changes: units, model and provider ids, extensions. */
const NEUTRAL_WORDS = [
  'KB',
  'MB',
  'ms',
  'md',
  'GEMINI',
  'gemini-tts',
  'openai',
  'model-a',
  'model-b',
];
const RESET_DATE = new Date('2099-01-15T12:00:00.000Z');

beforeAll(async () => {
  // The lazy chart chunk, compiled once so a case does not wait for it.
  await import('@/components/markdown/answer-chart/answer-chart-block');
}, 60_000);

function stringsOf(node: unknown): string[] {
  if (typeof node === 'string') {
    return [node];
  }
  return typeof node === 'object' && node !== null ? Object.values(node).flatMap(stringsOf) : [];
}

function isLatinLetter(character: string): boolean {
  return /[A-Za-z]/u.test(character);
}

/** Where the phrase starting at `start` ends, or -1. Placeholders leave a short gap on one line. */
function phraseEnd(text: string, parts: readonly string[], start: number): number {
  let end = start + (parts[0]?.length ?? 0);
  for (const part of parts.slice(1)) {
    const next = text.indexOf(part, end);
    const gap = next < 0 ? '' : text.slice(end, part === '' ? end : next);
    if (next < 0 || gap.length > 60 || gap.includes('\n')) {
      return -1;
    }
    end = next + part.length;
  }
  return end;
}

/** Blanks a whole phrase, never a piece of a longer Latin word. */
function removePhrase(text: string, value: string): string {
  const parts = value.split(/\{\w+\}/u);
  const head = parts[0] ?? '';
  let result = '';
  let copied = 0;
  for (let at = text.indexOf(head); at >= 0 && at < text.length; at = text.indexOf(head, at + 1)) {
    const end = at < copied ? -1 : phraseEnd(text, parts, at);
    if (end <= at || isLatinLetter(text.charAt(at - 1)) || isLatinLetter(text.charAt(end))) {
      continue;
    }
    result += `${text.slice(copied, at)} `;
    copied = end;
  }
  return result + text.slice(copied);
}

function screenStrings(): string[] {
  const found: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    // Code is content the model wrote, not chrome.
    if (node.parentElement?.closest('pre, code') === null) {
      found.push(node.textContent ?? '');
    }
  }
  for (const name of ['aria-label', 'title', 'placeholder', 'alt']) {
    for (const element of document.body.querySelectorAll(`[${name}]`)) {
      found.push(element.getAttribute(name) ?? '');
    }
  }
  return found.map((text) => text.trim()).filter((text) => text !== '');
}

function makeHelpers(locale: Locale, fixture: Fixture) {
  const dictionary = getDictionary(locale);
  const english = new Set(stringsOf(getDictionary(Locale.EN)));
  const direction = RTL_LOCALES.includes(locale) ? 'rtl' : 'ltr';
  const namespaces = new Set(Object.keys(dictionary));
  const hasRawKey = (text: string): boolean =>
    [...text.matchAll(/\b(\w+)\.[A-Za-z]/gu)].some((match) => namespaces.has(match[1] ?? ''));
  const t = (key: string, params?: Record<string, string | number>): string =>
    resolveTranslation(dictionary, key, params);
  const own = stringsOf(fixture);
  const content = [...own, ...own.map(shortAxisLabel)]
    .filter((text) => text !== '')
    .sort((a, b) => b.length - a.length);
  const chrome = stringsOf(dictionary)
    .filter((value) => /\p{L}{2}/u.test(value.replaceAll(/\{\w+\}/gu, '')))
    .sort((a, b) => b.length - a.length);
  const resetDate = new Intl.DateTimeFormat(`${locale}-u-nu-latn`, { dateStyle: 'medium' }).format(
    RESET_DATE,
  );

  /** No key, no unfilled slot, no native digit, and under another language no English chrome. */
  const expectCleanScreen = (where: string): void => {
    for (const text of screenStrings()) {
      expect(hasRawKey(text), `${where}: raw i18n key on screen: "${text}"`).toBe(false);
      expect(/\{\w+\}/u.test(text), `${where}: unfilled placeholder: "${text}"`).toBe(false);
      expect(NATIVE_DIGIT.test(text), `${where}: non-Latin digits: "${text}"`).toBe(false);
      if (locale === Locale.EN) {
        continue;
      }
      let rest = removePhrase(
        content.reduce((left, part) => left.replaceAll(part, ' '), text),
        resetDate,
      );
      for (const value of chrome) {
        const next = removePhrase(rest, value);
        if (next !== rest && english.has(value)) {
          expect(
            /[A-Za-z]{2,} [A-Za-z]{2,}/u.test(value),
            `${where}: untranslated sentence in the ${locale} dictionary: "${value}"`,
          ).toBe(false);
        }
        rest = next;
      }
      const left = NEUTRAL_WORDS.reduce((value, word) => removePhrase(value, word), rest);
      expect(/[A-Za-z]{2,}/u.test(left), `${where}: English chrome in "${text}"`).toBe(false);
    }
  };

  /** Every block that holds the language's own letters reads in the language's direction. */
  const expectBlockDirections = (root: ParentNode, where: string): number => {
    let checked = 0;
    for (const block of root.querySelectorAll('h1, h2, h3, p, li, th, td, table')) {
      const text = block.textContent ?? '';
      const set = block.getAttribute('dir');
      if (set === null || set === 'auto') {
        continue;
      }
      if (direction === 'ltr') {
        expect(set, `${where}: <${block.tagName}> "${text}"`).toBe('ltr');
        checked += 1;
      } else if (RTL_LETTER.test(text)) {
        expect(set, `${where}: <${block.tagName}> "${text}"`).toBe('rtl');
        checked += 1;
      }
    }
    for (const code of root.querySelectorAll('pre')) {
      expect(code.getAttribute('dir'), `${where}: code block`).toBe('ltr');
    }
    return checked;
  };

  const draw = (node: ReactElement): ReturnType<typeof render> =>
    render(node, {
      wrapper: ({ children }) => (
        <QueryClientProvider client={new QueryClient()}>
          <LocaleProvider initialLocale={locale} initialDictionary={dictionary}>
            {children}
          </LocaleProvider>
        </QueryClientProvider>
      ),
    });

  return { t, direction, draw, resetDate, expectCleanScreen, expectBlockDirections };
}

function longAnswer({ long }: Fixture): string {
  const row = (cells: string[]): string => `| ${cells.join(' | ')} |`;
  return [
    `## ${long.heading}`,
    long.intro,
    long.bullets.map((bullet) => `- ${bullet}`).join('\n'),
    `\`\`\`ts\n${long.code}\n\`\`\``,
    [
      row(long.table.header),
      row(long.table.header.map(() => '---')),
      ...long.table.rows.map(row),
    ].join('\n'),
    long.closing,
  ].join('\n\n');
}

function chartFence(chartType: string, chart: Chart, unit: string): string {
  const series = chart.labels.map((label, index) => ({ label, value: VALUES[index] }));
  const body = { chartType, title: chart.title, unit, note: chart.note, series };
  return `\`\`\`chart\n${JSON.stringify(body)}\n\`\`\``;
}

function ComposerChrome(): ReactElement {
  const { dir } = useTranslation();
  return <span data-testid="provider-dir" data-dir={dir} />;
}

function lane(id: string, content: string, extra: Record<string, unknown>): ChatMessage {
  return {
    id,
    threadId: 'thread-1',
    role: MessageRole.ASSISTANT,
    content,
    provider: 'openai',
    model: `model-${id}`,
    routingMode: null,
    routerModel: null,
    usedFallback: false,
    inputTokens: 1,
    outputTokens: 1,
    feedback: null,
    latencyMs: 1,
    metadata: {
      parallelExecution: true,
      parallelGroupId: 'q-1',
      status: 'completed',
      ...extra,
    },
    createdAt: '2026-12-30T12:00:00.000Z',
  };
}

it('finds the fixtures', () => {
  expect(FIXTURES.map((entry) => entry.locale)).toEqual(
    expect.arrayContaining([Locale.EN, Locale.AR]),
  );
  for (const { locale } of FIXTURES) {
    expect(Object.values(Locale), `unknown locale file ${locale}.json`).toContain(locale);
  }
});

describe.each(FIXTURES)('rich answers [$locale]', ({ locale, fixture }) => {
  const { t, direction, draw, resetDate, expectCleanScreen, expectBlockDirections } = makeHelpers(
    locale,
    fixture,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.files.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Blob(['x']))),
    );
    URL.createObjectURL = vi.fn(() => 'blob:file');
    URL.revokeObjectURL = vi.fn();
  });

  it(`[${locale}] L1 long answer: every block reads the right way, also half written`, () => {
    const where = `[${locale}] L1`;
    expect(NATIVE_DIGIT.test(stringsOf(fixture).join(' ')), `${where}: fixture digits`).toBe(false);
    const answer = longAnswer(fixture);
    const full = draw(
      <>
        <ComposerChrome />
        <AnswerBody content={answer} />
      </>,
    );
    expect(screen.getByTestId('provider-dir').dataset['dir'], where).toBe(direction);
    expect(document.documentElement.dir, `${where}: page direction`).toBe(direction);
    const { container } = full;
    for (const selector of ['h2', 'p', 'ul', 'li', 'table', 'th']) {
      expect(container.querySelector(selector)?.getAttribute('dir'), `${where}: ${selector}`).toBe(
        direction,
      );
    }
    expect(container.querySelectorAll('li'), where).toHaveLength(3);
    expect(container.querySelectorAll('tbody tr'), where).toHaveLength(2);
    expect(container.querySelector('pre'), where).toHaveTextContent(
      fixture.long.code.split('\n')[0] ?? '',
    );
    expect(expectBlockDirections(container, where)).toBeGreaterThan(8);
    expectCleanScreen(where);
    full.unmount();

    const characters = [...answer];
    const live = draw(<StreamLiveAnswer content="" isStreaming />);
    for (let step = 1; step <= 12; step += 1) {
      const part = characters.slice(0, Math.ceil((characters.length * step) / 12)).join('');
      live.rerender(<StreamLiveAnswer content={part} isStreaming />);
      expectBlockDirections(live.container, `${where} streaming ${String(step)}/12`);
    }
    // Cut words are not fixture strings, so the screen is judged once the whole answer is in.
    expect(live.container.querySelector('h2'), where).toHaveAttribute('dir', direction);
    expectCleanScreen(`${where} streamed`);
  });

  it(`[${locale}] L2 bar and hbar charts, and an invalid chart stays code`, async () => {
    const where = `[${locale}] L2`;
    const { bar, hbar, unit } = fixture.charts;
    const broken = JSON.stringify({
      chartType: 'bar',
      series: [{ label: bar.labels[0], value: -1 }],
    });
    const { container } = draw(
      <AnswerBody
        content={[
          chartFence('bar', bar, unit),
          chartFence('hbar', hbar, unit),
          `\`\`\`chart\n${broken}\n\`\`\``,
        ].join('\n\n')}
      />,
    );
    await waitFor(() => expect(screen.getAllByTestId('answer-chart'), where).toHaveLength(2));
    const figures = screen.getAllByTestId('answer-chart');
    for (const [index, chart] of [bar, hbar].entries()) {
      const figure = figures[index] as HTMLElement;
      expect(figure, where).toHaveAttribute('dir', direction);
      expect(figure, where).toHaveTextContent(chart.title);
      for (const [point, label] of chart.labels.entries()) {
        expect(figure, `${where}: ${label}`).toHaveTextContent(label);
        expect(figure, where).toHaveTextContent(`${String(VALUES[point])} ${unit}`);
      }
    }
    expect(figures[0], where).toHaveTextContent(t('answerChart.showValues'));
    expect(
      within(figures[0] as HTMLElement).getByRole('button', {
        name: t('answerChart.copySource'),
      }),
      where,
    ).toBeInTheDocument();
    expect(container.querySelector('pre code.language-chart'), where).toHaveTextContent('-1');
    expectCleanScreen(where);
  });

  it(`[${locale}] L3 donut and line charts with title and note`, async () => {
    const where = `[${locale}] L3`;
    const { donut, line } = fixture.charts;
    draw(
      <AnswerBody
        content={[chartFence('donut', donut, '%'), chartFence('line', line, '%')].join('\n\n')}
      />,
    );
    await waitFor(() => expect(screen.getAllByTestId('answer-chart'), where).toHaveLength(2));
    const figures = screen.getAllByTestId('answer-chart');
    for (const [index, chart] of [donut, line].entries()) {
      const figure = figures[index] as HTMLElement;
      expect(figure, where).toHaveAttribute('dir', direction);
      expect(figure, where).toHaveTextContent(chart.title);
      expect(figure, where).toHaveTextContent(chart.note ?? '');
      for (const [point, label] of chart.labels.entries()) {
        expect(figure, `${where}: ${label}`).toHaveTextContent(label);
        expect(figure, where).toHaveTextContent(`${String(VALUES[point])}%`);
      }
    }
    expectCleanScreen(where);
  });

  it(`[${locale}] L4 questions: picked, typed and sent`, async () => {
    const where = `[${locale}] L4`;
    const { questions } = fixture;
    const metadata = {
      blocks: {
        v: 1,
        items: [
          { id: 'b1', kind: 'text', markdown: questions.intro },
          {
            id: 'b2',
            kind: 'questions',
            setId: 'qs_1',
            limits: { otherMaxChars: 200 },
            items: questions.items.map((item, q) => ({
              id: `q${String(q)}`,
              question: item.question,
              allowOther: true,
              multi: q === 1,
              options: item.options.map((label, o) => ({
                id: `q${String(q)}o${String(o)}`,
                label,
                ...(q === 0 && o === 0
                  ? { recommended: true, description: questions.description }
                  : {}),
              })),
            })),
          },
        ],
      },
    };
    const openSet = findOpenQuestionSet([{ ...lane('a1', 'x', {}), metadata }]);
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    draw(
      <>
        <AnswerBody content="x" metadata={metadata} />
        <QuestionPanel openSet={openSet} isBusy={false} onSubmit={onSubmit} />
      </>,
    );
    const block = screen.getByTestId('questions-block');
    const panel = within(screen.getByTestId('question-panel'));
    expect(block, where).toHaveTextContent(questions.intro);
    expect(block, where).toHaveTextContent(t('chatQuestions.recommended'));
    expect(panel.getByText(t('chatQuestions.recommended')), where).toBeInTheDocument();
    for (const item of questions.items) {
      expect(panel.getByText(item.question), where).toHaveAttribute('dir', direction);
    }
    const option = (q: number, o: number): HTMLElement =>
      panel.getByText(questions.items[q]?.options[o] ?? '').closest('button') as HTMLElement;
    await user.click(option(0, 1));
    await user.click(option(1, 0));
    await user.click(option(1, 2));
    expect(option(1, 2), where).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(
      panel.getByLabelText(
        `${t('chatQuestions.otherLabel')}: ${questions.items[2]?.question ?? ''}`,
      ),
      { target: { value: questions.otherAnswer } },
    );
    fireEvent.change(panel.getByLabelText(t('chatQuestions.noteLabel')), {
      target: { value: questions.note },
    });
    expect(expectBlockDirections(block, where)).toBeGreaterThan(0);
    expectCleanScreen(where);
    await user.click(panel.getByRole('button', { name: t('chatQuestions.send') }));

    expect(onSubmit, where).toHaveBeenCalledWith({
      sourceMessageId: 'a1',
      answers: [
        { questionId: 'q0', optionIds: ['q0o1'] },
        { questionId: 'q1', optionIds: ['q1o0', 'q1o2'] },
        { questionId: 'q2', optionIds: [], otherText: questions.otherAnswer },
      ],
      note: questions.note,
    });
  });

  it(`[${locale}] L7 citations, maths, nested list and a link inside the sentence`, () => {
    const where = `[${locale}] L7`;
    const { heading, bullets, table } = fixture.long;
    const [first = '', second = '', third = ''] = bullets;
    // A full-width stop for the scripts written without spaces: the address must end before it.
    const stop = [Locale.ZH, Locale.JA].includes(locale) ? '\u3002' : (RTL_STOP[locale] ?? '');
    const { container } = draw(
      <AnswerBody
        content={[
          `1. ${first} [1]\n   - ${second} \`npm run x\`\n2. ${third} [2]`,
          `${heading} $x^2 + 1 = 0$`,
          `${heading} https://example.com/a${stop}`,
          `| ${table.header.join(' | ')} |\n|:--|:-:|--:|\n| ${first} [2] | 25.5 | \`a|b\` |`,
        ].join('\n\n')}
        metadata={{
          citations: [
            { index: 1, url: 'https://one.example/x', title: heading },
            { index: 2, url: 'https://two.example/y', title: first },
          ],
        }}
      />,
    );
    const chips = screen.getAllByRole('link', { name: / \u2014 (one|two)\.example$/u });
    expect(chips, where).toHaveLength(3);
    for (const chip of chips) {
      expect(chip, where).toHaveAttribute('dir', 'ltr');
    }
    expect(container.querySelector('ol'), where).toHaveAttribute('dir', direction);
    expect(container.querySelector('ol ul li'), where).toHaveAttribute('dir', direction);
    expect(container.querySelector('li code'), where).toHaveAttribute('dir', 'ltr');
    expect(container.querySelector('table'), where).toHaveAttribute('dir', direction);
    // The web draws no maths: the formula stays exactly as written.
    expect(container, where).toHaveTextContent('$x^2 + 1 = 0$');
    expect(screen.getByRole('link', { name: 'https://example.com/a' }), where).toHaveAttribute(
      'href',
      'https://example.com/a',
    );
  });

  it(`[${locale}] L5 delivered files and generated media: open and download`, async () => {
    const where = `[${locale}] L5`;
    const { files } = fixture;
    mocks.files.set('f1', { filename: files.pdfName, mimeType: 'application/pdf' });
    mocks.files.set('f2', { filename: files.sheetName, mimeType: 'application/vnd.ms-excel' });
    const { container } = draw(
      <AnswerBody
        content={files.answer}
        metadata={{
          deliveredFileIds: ['f1', 'f2'],
          mediaGenerations: [{ kind: 'audio', id: 'aud-1', prompt: files.audioPrompt }],
        }}
      />,
    );
    expect(container.querySelector('p'), where).toHaveAttribute('dir', direction);
    expect(
      screen.getByRole('region', { name: t('chat.fileCard.outputs.filesLabel') }),
      where,
    ).toBeInTheDocument();
    expect(screen.getByText(files.pdfName), where).toBeInTheDocument();
    expect(screen.getByText(files.sheetName), where).toBeInTheDocument();
    expect(screen.getByTestId('download-all'), where).toHaveTextContent(
      t('chat.fileCard.outputs.downloadAll', { count: 2 }),
    );
    const player = screen.getByTestId('audio-generation-player');
    expect(player.getAttribute('aria-label'), where).toBe(
      `${t('mediaUi.audio.label')}: ${files.audioPrompt}`,
    );
    expect(screen.getByRole('link', { name: t('common.download') }), where).toHaveAttribute(
      'download',
    );
    expectCleanScreen(where);

    const [pdfCard, sheetCard] = screen.getAllByTestId('attachment-file-preview');
    fireEvent.click(
      within(pdfCard as HTMLElement).getByRole('button', {
        name: (name) => name.includes(t('chat.attachment.view')),
      }),
    );
    await waitFor(() => expect(mocks.open, `${where}: open`).toHaveBeenCalled());
    fireEvent.click(
      within(sheetCard as HTMLElement).getByRole('button', {
        name: (name) => name.includes(t('chat.attachment.download')),
      }),
    );
    await waitFor(() =>
      expect(mocks.save, `${where}: download`).toHaveBeenCalledWith(
        'blob:file',
        files.sheetName,
        'application/vnd.ms-excel',
      ),
    );
  });

  it(`[${locale}] L6 reply choice, limit notice and thinking time`, async () => {
    const where = `[${locale}] L6`;
    const choose = vi
      .spyOn(chatRepository, 'chooseReply')
      .mockResolvedValue({ threadId: 'thread-1', chosenMessageId: 'b' });
    const notice = resolveChatLimitNoticeFromCode(ApiErrorCode.PROVIDER_COST_BUDGET_EXCEEDED);
    if (notice === null) {
      throw new Error(`${where}: no limit notice`);
    }
    const seconds = [1, 2, 5, 11];
    draw(
      <>
        <ParallelMessageGroup
          messages={[
            lane('a', fixture.replies.first, { canPickReply: true, replyChoice: 'CHOSEN' }),
            lane('b', fixture.replies.second, { canPickReply: true, replyChoice: 'NOT_CHOSEN' }),
          ]}
          t={t}
        />
        <ChatLimitNoticeCard notice={notice} />
        {seconds.map((count) => (
          <MessageReasoningPanel
            key={count}
            reasoning={fixture.reasoning}
            durationSeconds={count}
          />
        ))}
      </>,
    );
    for (const key of ['replyChoice.hint', 'replyChoice.inUse', 'replyChoice.notUsed']) {
      expect(screen.getByText(t(key)), `${where}: ${key}`).toBeInTheDocument();
    }
    expect(screen.getByText(t(notice.titleKey)), where).toBeInTheDocument();
    expect(
      screen.getByText(t(`${notice.bodyKey}CreditDated`, { date: resetDate })),
      `${where}: reset date`,
    ).toBeInTheDocument();
    for (const count of seconds) {
      expect(
        screen.queryByText(fixture.thoughtFor[String(count)] ?? ''),
        `${where}: thinking time for ${String(count)} seconds`,
      ).toBeInTheDocument();
    }
    expectCleanScreen(where);

    fireEvent.click(screen.getByRole('button', { name: t('replyChoice.use') }));
    await waitFor(() => expect(choose, `${where}: pick`).toHaveBeenCalledWith('thread-1', 'b'));
  });
});
