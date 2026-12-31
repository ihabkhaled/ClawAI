import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchFocusField } from '@/components/research/deep/chat/deep-research-focus-field';
import { DeepResearchProgressCard } from '@/components/research/deep/chat/deep-research-progress-card';
import { DeepResearchReportCard } from '@/components/research/deep/chat/deep-research-report-card';
import {
  DeepResearchChatStatus,
  DeepResearchReadRoute,
  DeepResearchSourceOwnership,
} from '@/enums/deep-research-chat.enum';
import type { DeepResearchChatJob } from '@/types/deep-research-chat.types';

vi.mock('@/lib/i18n', async () => (await import('./deep-chat-i18n.mock')).deepChatI18nModule());

const job: DeepResearchChatJob = {
  id: 'j',
  status: DeepResearchChatStatus.COMPLETED,
  stage: null,
  queuePosition: null,
  queriesUsed: 10,
  pagesRead: 7,
  sourcesFound: 30,
  createdAt: '2026-12-17T10:00:00.000Z',
  finishedAt: '2026-12-17T10:30:00.000Z',
  threadId: 't',
  coverage: {
    searches: 10,
    linksSeen: 30,
    pagesRead: 7,
    pagesReplaced: 2,
    pagesNotOpened: 1,
    languages: ['en'],
  },
  sources: [
    {
      index: 1,
      url: 'https://a.example/x',
      host: 'a.example',
      title: 'مصدر',
      sourceType: 'OFFICIAL',
      language: 'ar',
      ownershipLabel: DeepResearchSourceOwnership.STATE,
      ownershipSource: 'wikidata',
      readRoute: DeepResearchReadRoute.ARCHIVE,
      read: true,
    },
    {
      index: 2,
      url: 'https://b.example/y',
      host: 'b.example',
      title: null,
      sourceType: 'NEWS',
      language: null,
      ownershipLabel: DeepResearchSourceOwnership.UNKNOWN,
      readRoute: DeepResearchReadRoute.SNIPPET,
      read: false,
      openFailed: true,
    },
    {
      index: 3,
      url: 'https://c.example/z',
      host: 'c.example',
      title: null,
      sourceType: 'NEWS',
      language: null,
      ownershipLabel: DeepResearchSourceOwnership.UNKNOWN,
      readRoute: DeepResearchReadRoute.SNIPPET,
      read: false,
    },
  ],
};

describe('the chat report card, honest about what was read', () => {
  it('says what was read, read another way and could not be opened, and labels each source', () => {
    render(<DeepResearchReportCard job={job} onSummarize={vi.fn()} isSummarizing={false} />);
    expect(screen.getByTestId('deep-research-coverage').textContent).toContain(
      'read 7 pages (1 could not be opened)',
    );
    expect(screen.getByTestId('deep-research-replaced').textContent).toContain('2 of the pages');
    const section = screen.getByTestId('deep-research-report');
    expect(section.textContent).toContain('Official sites');
    expect(section.textContent).toContain('State-run');
    expect(section.textContent).toContain('wikidata');
    // Only the page that was tried and failed, not the link nobody tried.
    expect(section.textContent?.match(/Could not be opened/gu)).toHaveLength(1);
  });

  it('leaves the "read another way" line out when nothing was replaced', () => {
    const clean = { ...job, coverage: { ...job.coverage!, pagesReplaced: 0 } };
    render(<DeepResearchReportCard job={clean} onSummarize={vi.fn()} isSummarizing={false} />);
    expect(screen.queryByTestId('deep-research-replaced')).toBeNull();
  });
});

describe('what chat-service stored for the card', () => {
  it('says no model could write the report, that the sources are below and nothing was charged', () => {
    render(
      <DeepResearchReportCard
        job={job}
        meta={{ narration: null, sourcesOnly: true, reportWords: null, language: null }}
        onSummarize={vi.fn()}
        isSummarizing={false}
      />,
    );
    const note = screen.getByTestId('deep-research-sources-only').textContent ?? '';
    expect(note).toContain('No model could write the report');
    expect(note).toContain('not counted');
    expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull();
  });

  it('shows the progress line from the stored key with its section counters', () => {
    render(
      <DeepResearchProgressCard
        job={{ ...job, status: DeepResearchChatStatus.WRITING }}
        meta={{
          narration: { key: 'deepResearchChat.stage.writing', params: { done: 2, total: 6 } },
          sourcesOnly: false,
          reportWords: null,
          language: null,
        }}
        isLoading={false}
        isError={false}
        onCancel={vi.fn()}
        cancelOpen={false}
        cancelBody="The job stops now."
        onCancelOpenChange={vi.fn()}
        isCancelling={false}
        onStop={vi.fn()}
        isStopping={false}
      />,
    );
    expect(screen.getByTestId('deep-research-narration').textContent).toBe(
      'Writing the report - 2 of 6 sections written',
    );
  });
});

describe('the focus box', () => {
  it('is capped at the page form cap and follows the typed direction', () => {
    render(<DeepResearchFocusField value="أسعار بعد 2023" disabled={false} onChange={vi.fn()} />);
    const box = screen.getByTestId('deep-research-focus') as HTMLTextAreaElement;
    expect(box.maxLength).toBe(300);
    expect(box.getAttribute('dir')).toBe('auto');
  });
});

// Right-to-left and a 320 px screen cannot be measured in jsdom, so the source is held to the rules that
// make them work: logical sides only, rows that may shrink, and text that wraps.
const CHAT_DIR = resolve(__dirname, '..');
const sources = readdirSync(CHAT_DIR)
  .filter((name) => name.endsWith('.tsx'))
  .map((name) => [name, readFileSync(join(CHAT_DIR, name), 'utf8')] as const);

describe('Deep research chat cards and dialogs at 320 px and right-to-left', () => {
  it.each(sources)('%s uses no physical left or right class', (_name, text) => {
    expect(text).not.toMatch(/\b(?:ml|mr|pl|pr|left|right|text-left|text-right)-/u);
  });

  it('the cards fill the bubble and may shrink inside it', () => {
    for (const [name, text] of sources) {
      if (/-(?:progress|report|suggestion)-card\.tsx$/u.test(name)) {
        expect(text, name).toMatch(/w-full min-w-0/u);
      }
    }
  });

  it('source rows break long web text instead of widening the bubble', () => {
    const row = sources.find(([name]) => name === 'deep-research-source-row.tsx')?.[1] ?? '';
    expect(row).toContain('[overflow-wrap:anywhere]');
    expect(row).toContain('min-w-0');
    expect(row).toContain('<bdi>');
  });

  it('the dialog is capped to the screen width and its buttons may wrap', () => {
    const dialog = sources.find(([name]) => name === 'deep-research-gate-dialog.tsx')?.[1] ?? '';
    expect(dialog).toContain('max-w-md');
    // The shared dialog is one screen wide minus a margin, so 320 px never scrolls sideways.
    const shared = readFileSync(join(CHAT_DIR, '../../../ui/dialog.tsx'), 'utf8');
    expect(shared).toContain('w-[calc(100vw-1rem)]');
    expect(shared).toContain('overflow-x-hidden');
  });
});
