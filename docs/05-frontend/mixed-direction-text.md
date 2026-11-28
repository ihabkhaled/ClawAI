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
| User bubble, streaming answer, reasoning panels               | `BidiPlainText` (one direction per line)   |
| Quoted text above a user turn                                 | `resolveTextDirection` per quote           |
| Composer and edit-message field                               | `textFieldDirection` (`auto` once typed)   |

The Thread article renderer is unchanged: it takes its direction from the locale
of the translated article.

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

## Not covered

The lab result cards (best of N, consensus candidates, cost ensemble,
decomposition, pipeline, repair, role pack, verify), the raw-text toggle on the
compare card and the live work log still render plain text with no direction.
Use `BidiPlainText` when one of them is changed.

## Tests

`utilities/__tests__/text-direction.utility.test.ts` (sentences from the
production report) and `lib/markdown/__tests__/markdown-renderer-bidi.test.tsx`.
