import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { publicMarkdownComponents } from '@/components/chat-shares/public-markdown-components';
import { PUBLIC_MESSAGE_MAX_RENDER_CHARS } from '@/constants/public-share-render.constants';
import { rehypeShortenedTables } from '@/lib/markdown/rehype-shortened-tables';
import { rehypeTextDirection } from '@/lib/markdown/rehype-text-direction';
import { remarkCjk } from '@/lib/markdown/remark-cjk';
import type { PublicMarkdownRendererProps } from '@/types';
import { preparePublicMath } from '@/utilities/markdown-math.utility';
import {
  capShortenedMarkdown,
  shortenMarkdownTables,
} from '@/utilities/markdown-table-limit.utility';

/**
 * Renders one published message body.
 *
 * Three deliberate differences from the in-chat renderer:
 *
 * - **No `rehype-raw`.** react-markdown escapes HTML by default, so `<script>`,
 *   `<iframe>`, `onerror=`, inline `style`, and SVG payloads arrive as visible
 *   text. There is no sanitiser here because nothing unsanitised is ever parsed —
 *   which is a stronger guarantee than trusting a sanitiser's block-list.
 * - **No `rehype-highlight`.** Syntax highlighting walks every token of every code
 *   block; on a server-rendered page with a long conversation that is unbounded
 *   work on a request path a stranger can trigger. Code blocks stay readable
 *   without it.
 * - **A hard character cap.** A message containing a megabyte of nested emphasis
 *   is a denial-of-service against our own SSR, not just a slow page. Content past
 *   the cap is dropped and the truncation is stated, rather than silently losing
 *   text.
 *
 * The character cap does not bound table parsing, which is quadratic in cells, so an oversized
 * table is shortened first (`shortenMarkdownTables`, one linear pass) with a note and a CSV
 * download. The cap comes second, so that download holds the whole table.
 *
 * Direction works as in chat: `rehypeTextDirection` sets `dir` per block. It
 * only walks the tree, so it parses no HTML.
 *
 * This is a server component: no `'use client'`, no `memo`. Crawlers and
 * screen readers must receive the actual conversation text in the HTML response,
 * not an empty shell that hydrates later.
 */
export function PublicMarkdownRenderer({
  content,
  truncatedLabel,
  tableLabels,
  mathPlugins = null,
  maxChars = PUBLIC_MESSAGE_MAX_RENDER_CHARS,
}: PublicMarkdownRendererProps): React.ReactElement {
  const shortened = shortenMarkdownTables(content);
  const isTruncated = shortened.markdown.length > maxChars;
  const markdown = isTruncated
    ? capShortenedMarkdown(shortened.markdown, maxChars)
    : shortened.markdown;

  const math = preparePublicMath(markdown);
  const drawn = math.hasMath && mathPlugins !== null ? mathPlugins : null;

  return (
    <>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkCjk, ...(drawn?.remark ?? [])]}
        rehypePlugins={[
          ...(drawn?.rehype ?? []),
          [rehypeShortenedTables, { tables: shortened.tables, labels: tableLabels }],
          rehypeTextDirection,
        ]}
        components={publicMarkdownComponents}
      >
        {drawn === null ? markdown : math.markdown}
      </ReactMarkdown>
      {isTruncated ? (
        <p className="text-muted-foreground mt-1 text-xs italic">{truncatedLabel}</p>
      ) : null}
    </>
  );
}
