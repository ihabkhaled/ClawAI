import type { JsonObject } from '../../../../common/types/json.types';
import { describe, expect, it } from 'vitest';

import { RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS } from '../../constants/research-run-list.constants';
import { ResearchRunStatus } from '../../../../common/enums/research-run-status.enum';
import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { cutSnippetForList, toRunListView } from '../research-run-list-view.utility';
import type { ResearchRun } from '../../../../generated/prisma';

const RUNS = 30;
const ITEMS_PER_RUN = 40;
const FULL_SNIPPET_CHARS = 6_000;
/** The list answer for the worst realistic page (30 runs x 40 items) must stay under this many bytes. */
const LIST_BYTE_BUDGET = 1_500_000;

const itemOf = (index: number, snippetChars: number): JsonObject => ({
  id: `e${String(index)}`,
  title: `A page title that is long enough to look real ${String(index)}`,
  url: `https://example.org/some/long/path/to/an/article/${String(index)}`,
  snippet: 'x'.repeat(snippetChars),
  source: 'fetch',
  providerKind: 'TAVILY',
  publishedAt: null,
  fetchedAt: '2026-12-03T10:00:00.000Z',
  confidence: 0.8,
  fetch: { strategy: 'HTTP_PLAIN', attempts: [{ kind: 'HTTP_PLAIN', outcome: 'SUCCESS' }] },
  credibility: { sourceClass: 'NEWS', level: 'HIGH' },
});

const runOf = (index: number, snippetChars: number, itemCount = ITEMS_PER_RUN): ResearchRun => ({
  id: `run-${String(index)}`,
  userId: 'u1',
  requestedModel: null,
  requestedProvider: null,
  workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
  intent: 'what changed',
  status: ResearchRunStatus.COMPLETED,
  bundle: {
    intent: 'what changed',
    workflow: 'SEARCH_THEN_FETCH',
    items: Array.from({ length: itemCount }, (_, i) => itemOf(i, snippetChars)),
    warnings: [],
    mode: 'detailed',
  },
  trace: [],
  errorMessage: null,
  threadId: null,
  startedAt: new Date('2026-12-03T10:00:00.000Z'),
  completedAt: new Date('2026-12-03T10:01:00.000Z'),
});

const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));
const itemsOf = (run: ResearchRun): Array<Record<string, unknown>> =>
  (run.bundle as { items: Array<Record<string, unknown>> }).items;

describe('cutSnippetForList', () => {
  it('leaves a snippet that fits as it is', () => {
    expect(cutSnippetForList('short', 600)).toBe('short');
    const exact = 'y'.repeat(600);
    expect(cutSnippetForList(exact, 600)).toBe(exact);
  });

  it('cuts to the limit with the ellipsis inside it, and is idempotent', () => {
    const cut = cutSnippetForList('z'.repeat(5_000), 600);
    expect(cut).toHaveLength(600);
    expect(cut.endsWith('…')).toBe(true);
    expect(cutSnippetForList(cut, 600)).toBe(cut);
  });

  it('never leaves half of an emoji at the cut', () => {
    const text = `${'a'.repeat(597)}😀😀😀😀`;
    const cut = cutSnippetForList(text, 600);
    expect(cut.length).toBeLessThanOrEqual(600);
    const body = cut.slice(0, -1);
    const last = body.charCodeAt(body.length - 1);
    expect(last >= 0xd800 && last <= 0xdbff).toBe(false);
  });
});

describe('toRunListView', () => {
  it('cuts every long snippet, flags it, and keeps the other fields', () => {
    const view = toRunListView(runOf(1, FULL_SNIPPET_CHARS, 3));
    for (const item of itemsOf(view)) {
      expect((item['snippet'] as string).length).toBe(RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS);
      expect(item['snippetTruncated']).toBe(true);
      expect(item['url']).toContain('https://example.org/');
      expect(item['credibility']).toEqual({ sourceClass: 'NEWS', level: 'HIGH' });
    }
    expect(view.id).toBe('run-1');
    expect((view.bundle as { mode: string }).mode).toBe('detailed');
  });

  it('drops the extracted structured data from every item, cut snippet or not', () => {
    const run: ResearchRun = {
      ...runOf(1, 100),
      bundle: {
        items: [
          { ...itemOf(0, 100), structured: { headings: ['a'] } },
          { ...itemOf(1, FULL_SNIPPET_CHARS), structured: { tables: [] } },
        ],
      },
    };
    const before = JSON.stringify(run);

    const [fits, cut] = itemsOf(toRunListView(run));

    expect(fits).not.toHaveProperty('structured');
    expect(fits).not.toHaveProperty('snippetTruncated');
    expect(fits).toEqual(itemOf(0, 100));
    expect(cut).not.toHaveProperty('structured');
    expect(cut?.['snippetTruncated']).toBe(true);
    expect(JSON.stringify(run)).toBe(before);
  });

  it('does not flag or touch a snippet that already fits', () => {
    const run = runOf(1, 100, 2);
    const view = toRunListView(run);
    expect(view).toBe(run);
    expect(itemsOf(view)[0]).not.toHaveProperty('snippetTruncated');
  });

  it('does not change the stored run it was given (the detail route and other callers see the full text)', () => {
    const run = runOf(1, FULL_SNIPPET_CHARS, 2);
    const before = JSON.stringify(run);
    toRunListView(run);
    expect(JSON.stringify(run)).toBe(before);
    expect((itemsOf(run)[0]?.['snippet'] as string).length).toBe(FULL_SNIPPET_CHARS);
  });

  it('passes a run with no bundle items through untouched', () => {
    const running = { ...runOf(1, 10), bundle: {}, status: ResearchRunStatus.RUNNING };
    expect(toRunListView(running)).toBe(running);
    const odd = { ...runOf(2, 10), bundle: { items: 'nope' } };
    expect(toRunListView(odd)).toBe(odd);
    const oddItem = { ...runOf(3, 10), bundle: { items: [null, 7, 'x', { snippet: 5 }] } };
    expect(toRunListView(oddItem)).toBe(oddItem);
  });

  it('keeps the list answer for 30 runs x 40 items under the byte budget (measured)', () => {
    const runs = Array.from({ length: RUNS }, (_, i) => runOf(i, FULL_SNIPPET_CHARS));
    const before = bytesOf(runs);
    const after = bytesOf(runs.map(toRunListView));
    // Measured 2026-12-03: before 7,693,131 bytes, after 1,244,331 bytes.
    expect(before).toBeGreaterThan(7_000_000);
    expect(after).toBeLessThan(LIST_BYTE_BUDGET);
    expect(after).toBeLessThan(before / 5);
  });
});
