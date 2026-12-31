import { Download, ImageOff } from 'lucide-react';
import { isValidElement, useContext } from 'react';
import type { Components } from 'react-markdown';

import { CopyButton } from '@/components/common/copy-button';
import { AnswerChartBlockLazy } from '@/components/markdown/answer-chart/answer-chart-block.lazy';
import { ChatShortenedTableSlot } from '@/components/markdown/chat-shortened-table-slot';
import { CHART_FENCE_CLASS } from '@/constants/answer-chart.constants';
import { ComponentSize } from '@/enums';
import { useTranslation } from '@/lib/i18n';
import { extractTextFromReactNode } from '@/utilities';
import { ownImageUrl, outsideImageHost } from '@/utilities/markdown-image.utility';
import { citationIndexFromHref } from '@/utilities/message-citation.utility';

import { CitationLink } from './citation-link';
import { CitationsContext } from './citations-context';

function PreBlock({ children, ...props }: React.JSX.IntrinsicElements['pre']): React.JSX.Element {
  // Extracts the raw source of the enclosed <code> child once per render so
  // CopyButton can ship it to navigator.clipboard. The Markdown AST guarantees
  // <pre>'s only meaningful child is a single <code>, so this stays cheap.
  const codeText = extractTextFromReactNode(children);
  const isChart =
    isValidElement<{ className?: string }>(children) &&
    (children.props.className?.split(' ').includes(CHART_FENCE_CLASS) ?? false);
  const block = (
    <div dir="ltr" className="group/code relative my-2">
      <pre
        className="bg-muted overflow-x-auto rounded-lg p-3 pe-12 text-start text-[13px] leading-relaxed [unicode-bidi:isolate] sm:p-4 sm:pe-14"
        {...props}
        dir="ltr"
      >
        {children}
      </pre>
      {codeText.length > 0 ? (
        <CopyButton
          text={codeText}
          size={ComponentSize.SM}
          className="bg-background/80 hover:bg-background absolute end-2 top-2 h-7 w-7 opacity-100 backdrop-blur-sm transition-opacity md:opacity-0 md:group-hover/code:opacity-100 md:focus-visible:opacity-100"
        />
      ) : null}
    </div>
  );
  return isChart ? <AnswerChartBlockLazy source={codeText} fallback={block} /> : block;
}

function CodeBlock({
  children,
  className,
  ...props
}: React.JSX.IntrinsicElements['code']): React.JSX.Element {
  const isInline = !className;
  if (isInline) {
    return (
      <code
        className="bg-muted rounded px-1.5 py-0.5 font-mono text-[0.85em] break-words [unicode-bidi:isolate]"
        {...props}
        dir="ltr"
      >
        {children}
      </code>
    );
  }
  return (
    <code className={className} {...props} dir="ltr">
      {children}
    </code>
  );
}

function TableWrapper({
  children,
  ...props
}: React.JSX.IntrinsicElements['table']): React.JSX.Element {
  return (
    <div dir={props.dir} className="my-2 overflow-x-auto">
      <table className="border-border min-w-full border-collapse border text-sm" {...props}>
        {children}
      </table>
    </div>
  );
}

function TableHeader({ children, ...props }: React.JSX.IntrinsicElements['th']): React.JSX.Element {
  return (
    <th className="border-border bg-muted border px-3 py-2 text-start font-medium" {...props}>
      {children}
    </th>
  );
}

function TableCell({ children, ...props }: React.JSX.IntrinsicElements['td']): React.JSX.Element {
  return (
    <td className="border-border border px-3 py-2 text-start" {...props}>
      {children}
    </td>
  );
}

function Anchor({ children, ...props }: React.JSX.IntrinsicElements['a']): React.JSX.Element {
  const citations = useContext(CitationsContext);
  const citationIndex = citationIndexFromHref(props.href);
  const citation =
    citationIndex === null ? undefined : citations.find((entry) => entry.index === citationIndex);
  if (citation !== undefined) {
    return <CitationLink citation={citation}>{children}</CitationLink>;
  }
  // A `#` link is a jump inside this answer (a footnote), never a new tab.
  const inPage = props.href?.startsWith('#') === true;
  return (
    <a
      className="text-primary focus-visible:ring-ring break-words underline underline-offset-2 hover:no-underline focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none"
      target={inPage ? undefined : '_blank'}
      rel={inPage ? undefined : 'noopener noreferrer'}
      {...props}
    >
      {children}
    </a>
  );
}

function UnorderedList({
  children,
  ...props
}: React.JSX.IntrinsicElements['ul']): React.JSX.Element {
  return (
    <ul className="my-2 list-disc space-y-1 ps-6 text-start break-words" {...props}>
      {children}
    </ul>
  );
}

function OrderedList({ children, ...props }: React.JSX.IntrinsicElements['ol']): React.JSX.Element {
  return (
    <ol className="my-2 list-decimal space-y-1 ps-6 text-start break-words" {...props}>
      {children}
    </ol>
  );
}

function BlockQuote({
  children,
  ...props
}: React.JSX.IntrinsicElements['blockquote']): React.JSX.Element {
  return (
    <blockquote
      className="border-primary/30 text-muted-foreground my-2 border-s-4 ps-4 text-start break-words italic"
      {...props}
    >
      {children}
    </blockquote>
  );
}

function Heading1({ children, ...props }: React.JSX.IntrinsicElements['h1']): React.JSX.Element {
  return (
    <h1 className="mt-4 mb-2 text-start text-xl font-bold break-words" {...props}>
      {children}
    </h1>
  );
}

function Heading2({ children, ...props }: React.JSX.IntrinsicElements['h2']): React.JSX.Element {
  return (
    <h2 className="mt-3 mb-2 text-start text-lg font-bold break-words" {...props}>
      {children}
    </h2>
  );
}

function Heading3({ children, ...props }: React.JSX.IntrinsicElements['h3']): React.JSX.Element {
  return (
    <h3 className="mt-2 mb-1 text-start text-base font-semibold break-words" {...props}>
      {children}
    </h3>
  );
}

function Paragraph({ children, ...props }: React.JSX.IntrinsicElements['p']): React.JSX.Element {
  return (
    <p className="my-1.5 text-start leading-relaxed break-words" {...props}>
      {children}
    </p>
  );
}

function HorizontalRule(props: React.JSX.IntrinsicElements['hr']): React.JSX.Element {
  return <hr className="border-border my-4" {...props} />;
}

// Model-written disclosure (quiz answers, spoilers). Native <details> keeps
// keyboard + screen-reader semantics for free; only the look is ours. Logical
// properties (ps/pe/start) so the marker and padding mirror under RTL.
function Disclosure({
  children,
  ...props
}: React.JSX.IntrinsicElements['details']): React.JSX.Element {
  return (
    <details
      className="border-border bg-muted/40 group/details my-2 rounded-lg border px-3 py-2 text-start break-words open:pb-3"
      {...props}
    >
      {children}
    </details>
  );
}

function DisclosureSummary({
  children,
  ...props
}: React.JSX.IntrinsicElements['summary']): React.JSX.Element {
  return (
    <summary
      className="marker:text-muted-foreground focus-visible:ring-ring -mx-1 cursor-pointer rounded px-1 font-medium select-none group-open/details:mb-2 focus-visible:ring-2 focus-visible:outline-none"
      {...props}
    >
      {children}
    </summary>
  );
}

function KeyboardKey({
  children,
  ...props
}: React.JSX.IntrinsicElements['kbd']): React.JSX.Element {
  return (
    <kbd
      className="border-border bg-muted rounded border px-1.5 py-0.5 font-mono text-[0.85em] shadow-sm"
      {...props}
    >
      {children}
    </kbd>
  );
}

function Highlight({ children, ...props }: React.JSX.IntrinsicElements['mark']): React.JSX.Element {
  return (
    <mark className="rounded bg-yellow-200/70 px-0.5 text-inherit dark:bg-yellow-500/30" {...props}>
      {children}
    </mark>
  );
}

function ImageBlock({ src, alt, ...props }: React.JSX.IntrinsicElements['img']): React.JSX.Element {
  const { t } = useTranslation();
  const srcStr = typeof src === 'string' ? src : undefined;
  const ownSrc = ownImageUrl(srcStr);

  if (ownSrc === null) {
    const name = alt || outsideImageHost(srcStr);
    return (
      <span className="border-border text-muted-foreground my-1 inline-flex max-w-full items-center gap-1.5 rounded border border-dashed px-2 py-1 text-xs">
        <ImageOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">
          {t('chat.externalImageNotShown')}
          {name ? (
            <>
              {' · '}
              <bdi>{name}</bdi>
            </>
          ) : null}
        </span>
      </span>
    );
  }

  return (
    <span className="my-2 block">
      <span className="group relative inline-block">
        <img
          {...props}
          src={ownSrc}
          alt={alt ?? t('chat.generatedImage')}
          className="border-border max-h-[512px] max-w-full rounded-lg border"
          loading="lazy"
        />
        <a
          href={ownSrc}
          download
          className="bg-background/80 absolute end-2 top-2 rounded-md p-1.5 opacity-0 transition-opacity group-hover:opacity-100"
          title={t('chat.downloadImage')}
        >
          <Download className="h-4 w-4" />
        </a>
      </span>
    </span>
  );
}

export const markdownComponents: Components = {
  div: ChatShortenedTableSlot,
  img: ImageBlock,
  pre: PreBlock,
  code: CodeBlock,
  table: TableWrapper,
  th: TableHeader,
  td: TableCell,
  a: Anchor,
  ul: UnorderedList,
  ol: OrderedList,
  blockquote: BlockQuote,
  h1: Heading1,
  h2: Heading2,
  h3: Heading3,
  p: Paragraph,
  hr: HorizontalRule,
  details: Disclosure,
  summary: DisclosureSummary,
  kbd: KeyboardKey,
  mark: Highlight,
};
