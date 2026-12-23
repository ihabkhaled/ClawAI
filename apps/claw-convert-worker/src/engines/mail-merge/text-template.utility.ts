import { FileErrorCode, FileFormat } from '@claw/shared-types';

import { decodeText } from '../data/utilities/text.utility';
import {
  COMMENT_END,
  FIELD_MARK,
  PAGE_BREAKS,
  PLACEHOLDER_PATTERN,
  RAW_ELEMENTS,
  RAW_END,
  RAW_TEXT_ELEMENTS,
  TAG_ATTRIBUTE,
  TAG_NAME,
  TOKEN_CHARS,
  TOKEN_PATTERN,
} from './mail-merge.constants';
import { MailMergeReason } from './mail-merge.enum';
import { MailMergeError, overLimit } from './mail-merge.error';
import type { MergeTemplate, TokenFor } from './mail-merge.types';

export function escapeMarkup(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** The next match at or after `from`. The patterns are shared, so each search sets its own start. */
function matchFrom(pattern: RegExp, text: string, from: number): RegExpExecArray | null {
  pattern.lastIndex = from;
  return pattern.exec(text);
}

/** Just past the next match, or the end of the text. */
function endOf(text: string, pattern: RegExp, from: number): number {
  return matchFrom(pattern, text, from) === null ? text.length : pattern.lastIndex;
}

/** Just past the `>` that ends the tag: one inside a quoted value does not. */
function tagEnd(text: string, from: number): number {
  let at = from;
  while (at < text.length && text.charAt(at) !== '>') {
    at = endOf(text, TAG_ATTRIBUTE, at);
  }
  return at + 1;
}

/** Where the content of a script, title or similar ends: only its own end tag closes it. */
function rawEnd(text: string, name: string, from: number): number {
  let match = matchFrom(RAW_END, text, from);
  while (match !== null && match[1]?.toLowerCase() !== name) {
    match = matchFrom(RAW_END, text, RAW_END.lastIndex);
  }
  return match?.index ?? text.length;
}

/** The markup that starts at this `<`: what it hides, and where to read on. Null for a plain `<`. */
function markupAt(text: string, at: number): { hiddenTo: number; next: number } | null {
  if (text.startsWith('<!--', at)) {
    const end = endOf(text, COMMENT_END, at + 2);
    return { hiddenTo: end, next: end };
  }
  const tag = matchFrom(TAG_NAME, text, at)?.[0];
  if (tag === undefined) {
    const end = /[!/?]/u.test(text.charAt(at + 1)) ? endOf(text, />/gu, at) : null;
    return end === null ? null : { hiddenTo: end, next: end };
  }
  const end = tagEnd(text, at + tag.length);
  const name = tag.slice(1).toLowerCase();
  const isRaw = RAW_ELEMENTS.has(name);
  if (!isRaw && !RAW_TEXT_ELEMENTS.has(name)) {
    return { hiddenTo: end, next: end };
  }
  const next = rawEnd(text, name, end);
  // Inside an SVG a title may hold tags, so a title with a `<` in it is not plain text.
  return { hiddenTo: isRaw || text.slice(end, next).includes('<') ? next : end, next };
}

/** True when a field sits inside a tag, a comment, a script or a style, where escaping is not enough. */
function hasFieldInMarkup(text: string): boolean {
  // One pass, so a template full of open tags costs no more than its length.
  for (let at = text.indexOf('<'); at !== -1;) {
    const markup = markupAt(text, at);
    if (markup !== null && FIELD_MARK.test(text.slice(at, markup.hiddenTo))) {
      return true;
    }
    at = text.indexOf('<', markup?.next ?? at + 1);
  }
  return false;
}

/** The body of a page, so that combined copies share one head. */
function splitHtml(text: string): [string, string, string] {
  const open = /<body(?=[\s/>])/iu.exec(text);
  const close = text.toLowerCase().lastIndexOf('</body');
  if (open === null || close < open.index) {
    return ['', text, ''];
  }
  const start = tagEnd(text, open.index + open[0].length);
  return [text.slice(0, start), text.slice(start, close), text.slice(close)];
}

/** One filled copy per row, refused at the row that passes the limit and not after the last one. */
export function copiesWithin(
  rows: readonly (readonly string[])[],
  fill: (values: readonly string[]) => string,
  maxBytes: number,
): string[] {
  let bytes = 0;
  return rows.map((values) => {
    const copy = fill(values);
    bytes += Buffer.byteLength(copy);
    if (bytes > maxBytes) {
      throw overLimit('outputBytes', bytes, maxBytes);
    }
    return copy;
  });
}

export function textTemplate(bytes: Buffer, format: FileFormat, tokenFor: TokenFor): MergeTemplate {
  const source = decodeText(bytes).replaceAll(TOKEN_CHARS, '');
  if (format === FileFormat.HTML && hasFieldInMarkup(source)) {
    throw new MailMergeError(
      FileErrorCode.UNSUPPORTED_SOURCE,
      MailMergeReason.PLACEHOLDER_IN_MARKUP,
    );
  }
  // One pass over the template only, so a value is never read as a placeholder.
  const prepared = source.replaceAll(
    PLACEHOLDER_PATTERN,
    (whole: string, brace: string | undefined, mark: string | undefined) =>
      tokenFor(brace ?? mark ?? '', brace !== undefined) ?? whole,
  );
  if (prepared.includes('{{')) {
    throw new MailMergeError(FileErrorCode.UNSUPPORTED_SOURCE, MailMergeReason.BROKEN_PLACEHOLDER);
  }
  const escape = (value: string): string => {
    if (format === FileFormat.HTML) {
      return escapeMarkup(value).replaceAll('\n', '<br>');
    }
    return format === FileFormat.MD ? value.replaceAll('<', '&lt;') : value;
  };
  const fill = (part: string, values: readonly string[]): string =>
    part.replaceAll(TOKEN_PATTERN, (_, index: string) => escape(values[Number(index)] ?? ''));
  return {
    render: (values) => Promise.resolve(Buffer.from(fill(prepared, values), 'utf8')),
    combine: (rows, maxBytes) => {
      const [head, body, tail] =
        format === FileFormat.HTML ? splitHtml(prepared) : ['', prepared, ''];
      if ((head + tail).search(TOKEN_PATTERN) !== -1) {
        throw new MailMergeError(
          FileErrorCode.UNSUPPORTED_SOURCE,
          MailMergeReason.COMBINED_HEADER_FIELD,
        );
      }
      const copies = copiesWithin(rows, (values) => fill(body, values), maxBytes);
      const joined = copies.join(PAGE_BREAKS.get(format) ?? '');
      return Promise.resolve(Buffer.from(`${head}${joined}${tail}`, 'utf8'));
    },
  };
}
