import { fireEvent, render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PublicMarkdownRenderer } from '@/components/chat-shares/public-markdown-renderer';
import { ThreadArticleMarkdown } from '@/components/threads/article/thread-article-markdown';
import { MarkdownRenderer } from '@/lib/markdown/markdown-renderer';
import type { ThreadArticleLabels } from '@/types/thread-article.types';
import { saveBlobDownload } from '@/utilities/file-download.utility';

import { cpuMs } from '../../../utilities/__tests__/cpu-time.fixtures';

vi.mock('@/utilities/file-download.utility', () => ({ saveBlobDownload: vi.fn() }));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const TABLE_LABELS = {
  shortened: 'Shown {shownRows} of {totalRows} rows, {shownColumns} of {totalColumns} columns',
  hidden: 'Not shown',
  download: 'Download CSV',
};
const ARTICLE_LABELS: ThreadArticleLabels = {
  toc: 'On this page',
  copyLink: 'Copy link',
  linkCopied: 'Copied',
  note: 'Note',
  tip: 'Tip',
  warning: 'Warning',
  shortenedTable: TABLE_LABELS,
};

function table(columns: number, rows: number, prefix = ''): string {
  const line = (cell: string): string =>
    `|${Array.from({ length: columns }, () => cell).join('|')}|`;
  return [line('h'), line('-'), ...Array.from({ length: rows }, () => line('c'))]
    .map((text) => `${prefix}${text}`)
    .join('\n');
}

const SURFACES = [
  [
    'chat',
    (markdown: string) => <MarkdownRenderer content={markdown} />,
    'markdownTable.shortened',
  ],
  [
    'public share',
    (markdown: string) => (
      <PublicMarkdownRenderer content={markdown} truncatedLabel="cut" tableLabels={TABLE_LABELS} />
    ),
    'Shown 500 of 900 rows, 2 of 2 columns',
  ],
  [
    'Thread article',
    (markdown: string) => (
      <ThreadArticleMarkdown markdown={markdown} labels={ARTICLE_LABELS} truncatedLabel="cut" />
    ),
    'Shown 500 of 900 rows, 2 of 2 columns',
  ],
] as const;

beforeEach(() => {
  vi.mocked(saveBlobDownload).mockClear();
});

describe.each(SURFACES)(
  'large tables on the %s renderer',
  (_name, element, message) => {
    it('draws the first part as a table, with a note and the full download', async () => {
      const { container } = render(element(`${table(2, 900)}\n\nAfter the table.`));

      expect(container.querySelectorAll('tbody tr')).toHaveLength(500);
      expect(screen.getByRole('note')).toHaveTextContent(message);
      expect(container.textContent).toContain('After the table.');
      expect(container.textContent).not.toContain('claw-table');

      fireEvent.click(within(screen.getByRole('note')).getByRole('button'));

      const [blob, name] = vi.mocked(saveBlobDownload).mock.calls[0] ?? [];
      expect(name).toBe('table.csv');
      expect((await blob?.text())?.trim().split('\r\n')).toHaveLength(901);
    });

    it('leaves no placeholder text for the tables past the note limit', () => {
      // Each is one table too wide, so thirty of them pass the limit of twenty notes.
      const { container } = render(
        element(Array.from({ length: 30 }, () => table(60, 5)).join('\n\n')),
      );

      expect(container.querySelectorAll('[role="note"]')).toHaveLength(20);
      expect(container.textContent).not.toContain('claw-table');
      expect(container.textContent).not.toContain('\u{E000}');
    });

    it.each(['-', '*', '1.'])(
      'never shows the placeholder under an empty `%s` list item',
      (marker) => {
        // Nothing is left of the budget, so the table is only a note.
        const spent = Array.from({ length: 12 }, () => table(10, 100)).join('\n\n');
        const { container } = render(element(`${spent}\n\n${marker}\n${table(10, 100, '    ')}`));

        expect(container.textContent).not.toContain('claw-table');
        // The note must not have been pushed into a code block.
        expect(container.querySelector('pre')).toBeNull();
      },
    );

    it('puts the note inside the quote or list that holds the table', () => {
      const { container } = render(element(`${table(2, 900, '> ')}`));

      expect(container.querySelector('blockquote [role="note"]')).not.toBeNull();
    });

    it('puts the note inside a list item', () => {
      const { container } = render(element(`- item\n\n${table(2, 900, '  ')}`));

      expect(container.querySelector('li [role="note"]')).not.toBeNull();
    });

    it('draws an ordinary table with no note', () => {
      const { container } = render(element(table(6, 30)));

      expect(container.querySelectorAll('tbody tr')).toHaveLength(30);
      expect(screen.queryByRole('note')).toBeNull();
    });

    it('keeps a table inside a code fence whole', () => {
      const { container } = render(element(`\`\`\`\n${table(2, 900)}\n\`\`\``));

      expect(container.querySelector('table')).toBeNull();
      expect(container.querySelector('pre')?.textContent?.trim().split('\n')).toHaveLength(902);
      expect(screen.queryByRole('note')).toBeNull();
    });
    // Each case draws thousands of cells in jsdom, which is slow when the whole suite shares a CPU.
  },
  30_000,
);

describe('a shared message longer than its character cap', () => {
  const longTable = table(2, 12_000);

  it('offers the whole table, not the part inside the cap', async () => {
    const { container } = render(
      <PublicMarkdownRenderer
        content={longTable}
        truncatedLabel="cut"
        tableLabels={TABLE_LABELS}
      />,
    );

    expect(screen.getByRole('note')).toHaveTextContent('Shown 500 of 12000 rows');
    expect(container.textContent).not.toContain('cut');
    fireEvent.click(within(screen.getByRole('note')).getByRole('button'));
    const [blob] = vi.mocked(saveBlobDownload).mock.calls[0] ?? [];
    expect((await blob?.text())?.trim().split('\r\n')).toHaveLength(12_001);
  });

  it('never leaves half a placeholder where the cap falls', () => {
    const notePlace = table(2, 600).length;
    // A placeholder is longer than three characters, so a step of three still lands inside one.
    for (let lead = 39_990 - 3_100; lead < 40_010 - 3_000; lead += 3) {
      const markdown = `${'a'.repeat(lead)}\n\n${table(2, 600)}\n\ntail`;
      const { container, unmount } = render(
        <PublicMarkdownRenderer content={markdown} truncatedLabel="x" tableLabels={TABLE_LABELS} />,
      );

      expect(container.textContent, String(lead + notePlace)).not.toContain('claw-');
      expect(container.textContent).not.toContain('\u{E000}');
      unmount();
    }
  }, 120_000);
});

describe('large tables on the server render', () => {
  // The parser alone takes 28 to 34 seconds on these two.
  it.each([
    ['20,000 columns', table(20_000, 1)],
    ['15,000 rows', table(2, 15_000)],
    ['800 small tables', Array.from({ length: 800 }, () => table(5, 5)).join('\n\n')],
  ])(
    'renders a Thread article with %s quickly',
    (_name, markdown) => {
      const started = cpuMs();
      const html = renderToStaticMarkup(
        <ThreadArticleMarkdown markdown={markdown} labels={ARTICLE_LABELS} truncatedLabel="cut" />,
      );

      // Under coverage on a shared CI runner this took 5.06 s once (2026-11-30). Without the cut the
      // same input takes about 17 s on a desktop without coverage, so 10 s still catches a regression.
      expect(cpuMs() - started).toBeLessThan(10_000);
      expect(html).toContain('data-testid="shortened-table-notice"');
      expect(html.split(/<t[hd][ >]/).length - 1).toBeLessThanOrEqual(5_000);
    },
    30_000,
  );
});

describe('large tables while a message grows', () => {
  it('keeps the note mounted as more rows arrive', () => {
    const { rerender } = render(<MarkdownRenderer content={table(2, 600)} />);
    const note = screen.getByRole('note');

    rerender(<MarkdownRenderer content={table(2, 700)} />);

    expect(screen.getByRole('note')).toBe(note);
  });

  it('does not let model HTML forge a note', () => {
    render(<MarkdownRenderer content='<div data-shortened-table="0">forged</div>' />);

    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByText('forged')).toBeInTheDocument();
  });
});
