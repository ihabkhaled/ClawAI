import { LimitUnit } from '../../../common/enums';
import { MAX_XML_DEPTH, XML_ENTITIES } from '../constants/document-translation.constants';
import { XmlTokenKind } from '../enums/document-translation.enums';
import { TranslationError } from '../errors/translation.error';
import type { XmlBudget, XmlEdit, XmlToken } from '../types/document-translation.types';

/*
 * A small linear XML tokenizer. It records positions only, so a file is edited by replacing exact
 * ranges and every other byte stays as it was. A DTD is refused (no entity expansion).
 */

/** Where a comment or processing instruction ends; a DTD or CDATA section is refused. */
function skipped(xml: string, at: number): number | null {
  const pairs = [
    ['<?', '?>'],
    ['<!--', '-->'],
  ] as const;
  for (const [start, end] of pairs) {
    if (xml.startsWith(start, at)) {
      const found = xml.indexOf(end, at + start.length);
      if (found === -1) {
        throw TranslationError.corrupt();
      }
      return found + end.length;
    }
  }
  if (xml.startsWith('<!', at)) {
    throw TranslationError.corrupt();
  }
  return null;
}

/** The `>` that ends the tag opened at `from`, skipping quoted attribute values. */
function tagEnd(xml: string, from: number): number {
  let quote = '';
  for (let index = from + 1; index < xml.length; index += 1) {
    const char = xml.charAt(index);
    if (quote !== '') {
      quote = char === quote ? '' : quote;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      return index + 1;
    } else if (char === '<') {
      break;
    }
  }
  throw TranslationError.corrupt();
}

function tagToken(xml: string, start: number): XmlToken {
  const end = tagEnd(xml, start);
  const isClose = xml.charAt(start + 1) === '/';
  const isEmpty = !isClose && xml.charAt(end - 2) === '/';
  const body = xml.slice(start + (isClose ? 2 : 1), end - (isEmpty ? 2 : 1));
  const space = body.search(/\s/u);
  const name = space === -1 ? body : body.slice(0, space);
  const open = isEmpty ? XmlTokenKind.EMPTY : XmlTokenKind.OPEN;
  return { kind: isClose ? XmlTokenKind.CLOSE : open, name, start, end };
}

/**
 * Tokens of a well-formed document, one at a time so that a part full of tiny elements is never held
 * as a list. Unbalanced tags are a corrupt file; `budget` is shared by all parts of one file.
 */
export function* tokenizeXml(xml: string, budget: XmlBudget): Generator<XmlToken> {
  const open: string[] = [];
  let at = 0;
  let elements = 0;
  while (at < xml.length) {
    const next = xml.indexOf('<', at);
    if (next === -1) {
      break;
    }
    if (next > at) {
      yield { kind: XmlTokenKind.TEXT, name: '', start: at, end: next };
    }
    const jump = skipped(xml, next);
    if (jump !== null) {
      at = jump;
      continue;
    }
    const token = tagToken(xml, next);
    if (token.kind === XmlTokenKind.OPEN) {
      open.push(token.name);
    } else if (token.kind === XmlTokenKind.CLOSE && open.pop() !== token.name) {
      throw TranslationError.corrupt();
    }
    if (open.length > MAX_XML_DEPTH) {
      throw TranslationError.corrupt();
    }
    elements += 1;
    if (token.kind !== XmlTokenKind.CLOSE) {
      budget.used += 1;
      if (budget.used > budget.limit) {
        throw TranslationError.limit(budget.limit, budget.used, LimitUnit.ITEMS);
      }
    }
    yield token;
    at = token.end;
  }
  if (open.length > 0 || elements === 0) {
    throw TranslationError.corrupt();
  }
}

export function decodeEntities(value: string): string {
  return value.replaceAll(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-z]{2,4});/gu, (whole, body: string) => {
    if (!body.startsWith('#')) {
      return XML_ENTITIES.get(body) ?? whole;
    }
    const code = body.startsWith('#x')
      ? Number.parseInt(body.slice(2), 16)
      : Number.parseInt(body.slice(1), 10);
    return code <= 0x10_ff_ff ? String.fromCodePoint(code) : whole;
  });
}

/** Characters no XML 1.0 part may carry are dropped; markup characters are escaped. */
export function escapeXmlText(value: string): string {
  return (
    value
      // oxlint-disable-next-line security/detect-unsafe-regex -- one negated character class, linear
      .replaceAll(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
  );
}

export function applyEdits(xml: string, edits: readonly XmlEdit[]): string {
  const ordered = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: string[] = [];
  let at = 0;
  for (const edit of ordered) {
    out.push(xml.slice(at, edit.start), edit.value);
    at = edit.end;
  }
  out.push(xml.slice(at));
  return out.join('');
}

/** Value of one attribute inside a single start tag. */
export function readAttribute(tag: string, name: string): string | null {
  const marker = ` ${name}="`;
  const at = tag.indexOf(marker);
  if (at === -1) {
    return null;
  }
  const from = at + marker.length;
  const to = tag.indexOf('"', from);
  return to === -1 ? null : decodeEntities(tag.slice(from, to));
}

/** The start tag with the attribute set to `value`. */
export function withAttribute(tag: string, name: string, value: string): string {
  const marker = ` ${name}="`;
  const next = ` ${name}="${value}"`;
  const at = tag.indexOf(marker);
  if (at !== -1) {
    const to = tag.indexOf('"', at + marker.length);
    return `${tag.slice(0, at)}${next}${tag.slice(to + 1)}`;
  }
  const cut = tag.endsWith('/>') ? tag.length - 2 : tag.length - 1;
  return `${tag.slice(0, cut)}${next}${tag.slice(cut)}`;
}
