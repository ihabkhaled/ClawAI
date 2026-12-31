# Mixed-direction text (Arabic, Persian, Urdu, Hebrew with English)

A reader can use the English UI and get an Arabic answer full of English brand
names. The direction therefore comes from each block of text, not from the locale.

## The rule

`utilities/text-direction.utility.ts` (`resolveTextDirection`):

| Block text                                   | Direction            |
| -------------------------------------------- | -------------------- |
| First strong letter is right-to-left         | `rtl`                |
| Right-to-left letters are 30% or more        | `rtl`                |
| Any other text with letters                  | `ltr`                |
| No letters (numbers, punctuation, code only) | none, so it inherits |

Code, inline code and URLs do not vote. Right-to-left scripts are matched by
Unicode script property, so presentation forms are included.

## Where it applies

| Surface                                                       | How                                        |
| ------------------------------------------------------------- | ------------------------------------------ |
| Every rendered answer (bubble, compare, parallel, judge, ...) | `MarkdownRenderer` + `rehypeTextDirection` |
| Public share pages and the board reader                       | `PublicMarkdownRenderer` + same plugin     |
| User bubble, reasoning panels                                 | `BidiPlainText` (one direction per line)   |
| Streaming answer                                              | `StreamLiveAnswer`: `AnswerText` per block |
| Quoted text above a user turn                                 | `resolveTextDirection` per quote           |
| Composer and edit-message field                               | `textFieldDirection` (`auto` once typed)   |
| Lab result cards (see below)                                  | `AnswerBody` / `AnswerText`                |
| Compare and expanded-answer raw view                          | `BidiPlainText` (monospace, per line)      |
| Work log (`NarrationLog`)                                     | `BidiPlainText` per line                   |
| Thread article body                                           | `rehypeTextDirection` per block            |
| Thread board card, list row, comments, suggestions            | `resolveTextDirection` on the text element |

### Lab result cards (2026-11-29)

Best of N (answer and candidates), Consensus (final answer, agreements,
disagreements, contradictions, rationale), Cost ensemble (answer and classifier
reasoning), Decomposition (answer, sub-task title and result), Pipeline (answer
and stage previews), Repair, Role pack (answer and member outputs) and Verify
(answer and each issue) render answer text through
`AnswerBody` or `AnswerText` (ADR-349): markdown, one direction per block. The consensus lists, the consensus
rationale and the classifier reasoning stay in `BidiPlainText`. A title or a
list item that is not a block of lines (`CardTitle`, a `li`) takes
`dir={resolveTextDirection(text)}` directly. A line with no letters inherits the direction of its block.

### Thread article (2026-11-29)

The article keeps the direction of its language on its `<article>` (from
`contentLocale`), and every block inside now takes its own direction as well:
`ThreadArticleMarkdown` runs `rehypeTextDirection` after `rehypeThreadHeadings`.
An English quotation in an Arabic article reads left to right, an Arabic aside
in an English article reads right to left. The plugin only writes `dir` while
walking the tree and parses no HTML (`skipHtml` still drops raw HTML), so it
cannot let model text set a direction. The heading, callout and table
components pass `dir` through (`ThreadArticleHeadingProps.dir`,
`ThreadArticleCalloutProps.dir`, and the table's scroll box). Board cards and the
owner's Threads list set `dir` on the title and the excerpt from their own text,
so an Arabic title on the English UI is right to left even though the card
itself is not.

## The plugin

`lib/markdown/rehype-text-direction.ts` sets `dir` on paragraphs, lists, items,
headings, quotes, tables, cells, `details` and `summary`.

- It runs after `rehype-sanitize` and `rehype-highlight`. The sanitize schema
  allows no `dir`, so the only values in the page are the ones the plugin writes.
- `code` and `pre` are `ltr` with `unicode-bidi: isolate`. Links and `kbd` with no
  right-to-left letter are `ltr`. Citation chips are isolated.
- The list takes the direction of all its text, which decides the marker side. An
  item that reads the other way keeps the list's `dir` and wraps its inline
  content in `<bdi dir>`. Without this its marker moves to the unpadded side.
- A table's scroll box takes the table's direction, so a wide right-to-left table
  opens at its first column.

## Still plain

Text that is not model or user prose (model ids, provider names, latency,
counts) takes the direction of its block. The Thread owner's step excerpts and
the reviewer's blocker quotes keep `dir="auto"` (first letter decides). Use
`BidiPlainText` when a new surface shows model or user text.

## Tests

`utilities/__tests__/text-direction.utility.test.ts` (sentences from the
production report), `lib/markdown/__tests__/markdown-renderer-bidi.test.tsx`,
`components/chat/__tests__/lab-result-cards-bidi.test.tsx` (every lab card and
the Compare raw view), `components/chat/__tests__/narration-log.test.tsx` (work
log lines) and `components/threads/__tests__/thread-mixed-direction.test.tsx`
(article blocks, board card, list row, comment).

## Controls follow the interface direction (2026-12-03)

Text direction (above) is per block of text. The direction of a CONTROL is the interface's: `LocaleDirectionProvider`
in `app/providers.tsx` gives Radix (tabs, select, dropdown menu, toast) the direction of the active locale. Radix
defaults to `ltr` and writes `dir` on its own element, which overrides `<html dir="rtl">` for everything inside it.
Test: `components/ui/__tests__/locale-direction-provider.test.tsx`.

Tables follow the interface direction too: the shared `components/ui/table.tsx` and every hand-written table use
`text-start` / `text-end` / `pe-*`, never `text-left` / `text-right`, which kept Arabic headers on the left of cells
aligned right. Tests: `components/ui/__tests__/table-logical-direction.test.tsx` (classes, all table files) and
`tests/e2e/topbar-title-table-rtl.spec.ts` (computed alignment in a real browser).

A header that names no alignment at all keeps the browser's `center`: a class on `thead` or `tr` does not reach it.
`app/globals.css` therefore sets `th { text-align: inherit }` in the base layer, which every utility and component
rule still overrides. Test: `app/__tests__/table-header-alignment.test.ts`.

The research transcript panel (`components/chat/research-transcript-panel.tsx`) follows the same rules: a source title
gets `resolveTextDirection` (no result means inherit, never a bare `dir="auto"`), and the snippet and the extracted page text
are `BidiPlainText`, one direction per line. The same holds for the run details, the evidence viewer and the runs list.
Test: `components/chat/__tests__/research-transcript-panel.test.tsx`.

Lists inside a sentence use the language's own separators (`formatLocalList`, `Intl.ListFormat`), not a Latin comma.

## Money and progress bars (2026-12-25)

- `utilities/bidi-amount.utility.ts` (`isolateBidiAmount`) keeps a signed or Arabic-formatted amount in reading
  order with Unicode isolates. `formatMicroUsd`, `formatMicroUsdDelta`, `formatMinorAmount` and the billing
  dashboard formatter go through it. A new money formatter must too. The display-currency formatter
  (`useMoneyFormatter`, unsigned prices) is not covered.
- `components/ui/progress.tsx` mirrors itself in RTL (`rtl:-scale-x-100`). A caller must not add its own flip.

## Rich answers (2026-12-31)

- Question, option, chart label and note text use `resolveTextDirection`, not `dir="auto"`: an Arabic line that opens
  with "Python" must still read right to left. Text fields people type in keep `dir="auto"`.
- A chart value is a `<bdi>` with no forced side, so a Latin unit stays after its number and an Arabic one too.
- `lib/markdown/remark-cjk.ts` draws bold beside Chinese and Japanese punctuation and ends a bare address at
  `。、，،؟` and the like. Tests: `markdown-renderer-cjk`, `rich-answers-mixed-direction`, `rich-answers-languages`.
