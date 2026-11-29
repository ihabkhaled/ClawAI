import { LiveFeedEventKind } from '../../../../generated/prisma';
import type { ExportDocument, HistoryEventView } from '../../types/history.types';
import { buildMarkdownExport, buildTextExport } from '../history-export.utility';

const at = (minute: number): number => Date.UTC(2026, 10, 22, 10, minute, 0);

const card = (over: Partial<HistoryEventView>): HistoryEventView => ({
  id: over.title ?? 'e',
  eventKey: 'k',
  kind: LiveFeedEventKind.SUMMARY,
  highlightType: null,
  startAt: at(0),
  endAt: null,
  importance: 1,
  confidence: null,
  title: 'Card',
  body: 'Body',
  evidence: [],
  version: 1,
  translated: false,
  ...over,
});

const doc = (over: Partial<ExportDocument> = {}): ExportDocument => ({
  sessionId: 's1',
  title: 'Launch keynote',
  sourceKind: 'HLS',
  sourceUrl: null,
  startedAt: new Date(at(0)),
  videoStartMs: null,
  language: 'en',
  truncated: false,
  captionsTruncated: false,
  events: [
    card({ title: 'Opening', body: 'Welcome.' }),
    card({
      kind: LiveFeedEventKind.HIGHLIGHT,
      title: 'Price',
      body: 'It costs 5.',
      startAt: at(2),
    }),
    card({ kind: LiveFeedEventKind.FINAL, title: 'Wrap up', body: 'The launch.', startAt: at(9) }),
    card({
      kind: LiveFeedEventKind.REPORT,
      title: 'Report',
      body: 'Chapters here.',
      endAt: at(11),
    }),
    card({
      kind: LiveFeedEventKind.CONTEXT,
      title: 'About the launch',
      body: 'Topic\nA product launch.\n\nKey facts\n- It costs 5 [1].',
    }),
  ],
  captions: [
    { startAt: at(0), text: 'Welcome everyone.' },
    { startAt: at(2), text: 'It costs five.' },
  ],
  ...over,
});

const order = (text: string, parts: readonly string[]): number[] =>
  parts.map((part) => {
    const index = text.indexOf(part);
    expect(index, `missing ${part}`).toBeGreaterThanOrEqual(0);
    return index;
  });

// Owner 2026-11-29: an export carries the summary, the highlights, the captions and the context.
describe('live export sections', () => {
  it('writes summary, context, highlights, timeline and captions in that order', () => {
    const markdown = buildMarkdownExport(doc());
    const positions = order(markdown, [
      '## Summary',
      '## Context and research',
      '## Highlights',
      '## Timeline',
      '## Captions',
    ]);

    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(markdown).toContain('The launch.');
    expect(markdown).toContain('Chapters here.');
    expect(markdown).toContain('It costs 5 [1].');
    expect(markdown).toContain('### 10:02:00 Price');
    expect(markdown).toContain('### 10:00:00 Opening');
    expect(markdown).toContain('- 10:02:00 It costs five.');
  });

  it('uses the summary cards as the summary when there is no final card or report', () => {
    const markdown = buildMarkdownExport(
      doc({ events: [card({ title: 'Opening', body: 'Welcome.' })], captions: [] }),
    );

    expect(markdown).toContain('## Summary');
    expect(markdown).toContain('### 10:00:00 Opening');
    expect(markdown).not.toContain('## Timeline');
    expect(markdown).not.toContain('## Highlights');
    expect(markdown).not.toContain('## Captions');
    expect(markdown).not.toContain('## Context and research');
  });

  it('writes the headings in the viewer language', () => {
    const markdown = buildMarkdownExport(doc({ language: 'ar-EG' }));

    expect(markdown).toContain('## الملخص');
    expect(markdown).toContain('## أبرز اللحظات');
    expect(markdown).toContain('## الترجمة النصية');
  });

  it('says when the captions were cut', () => {
    expect(buildMarkdownExport(doc({ captionsTruncated: true }))).toContain(
      'The captions were cut',
    );
  });

  it('carries the same sections in plain text', () => {
    const text = buildTextExport(doc());

    order(text, ['SUMMARY', 'CONTEXT AND RESEARCH', 'HIGHLIGHTS', 'CAPTIONS']);
    expect(text).toContain('[10:02:00] Price');
    expect(text).toContain('[10:00:00] Welcome everyone.');
  });

  // 2026-11-29: a video summary's export showed the clock time of the processing.
  it('shows times as positions in the video for a summary', () => {
    const text = buildTextExport(doc({ videoStartMs: at(0) }));

    expect(text).toContain('[2:00] Price');
    expect(text).toContain('[0:00] Welcome everyone.');
    expect(text).toContain('Time range: 0:00 - 11:00');
    expect(text).not.toContain('[10:02:00]');
  });
});
