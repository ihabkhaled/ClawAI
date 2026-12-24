import { FileErrorCode } from '@claw/shared-types';

import { DataError } from '../data.error';
import {
  XML_ASIDES,
  XML_ATTRIBUTE,
  XML_CDATA,
  XML_MAX_NAMESPACES,
  XML_NAMED,
  XML_REFERENCE,
  XML_TAG,
} from '../xml.constants';
import type { Scope, XmlToken } from '../xml.types';
import { assertWithin } from './limits.utility';
import { assertTagFits } from './xml-tag.utility';

function broken(): DataError {
  return new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'workbook' });
}

function decoded(text: string): string {
  const lines = text.includes('\r') ? text.replaceAll(/\r\n?/g, '\n') : text;
  if (!lines.includes('&')) {
    return lines;
  }
  return lines.replaceAll(XML_REFERENCE, (_, hex?: string, decimal?: string, name?: string) => {
    const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
    const letter = name === undefined ? null : XML_NAMED.get(name);
    if (letter === undefined || (letter === null && !(code > 0 && code <= 0x10_ff_ff))) {
      throw broken();
    }
    return letter ?? String.fromCodePoint(code);
  });
}

/** A tag, asked by namespace: two programs may use different prefixes for the same thing. */
export class XmlTag {
  constructor(
    readonly name: string,
    private readonly source: string,
    private readonly scope: Scope,
  ) {}

  is(namespace: string, local: string): boolean {
    return this.matches(this.name, namespace, local);
  }

  attribute(namespace: string, local: string): string | null {
    if (!this.source.includes(local)) {
      return null;
    }
    for (const [, name = '', double, single] of this.source.matchAll(XML_ATTRIBUTE)) {
      if (this.matches(name, namespace, local)) {
        return decoded(double ?? single ?? '');
      }
    }
    return null;
  }

  private matches(name: string, namespace: string, local: string): boolean {
    if (!name.endsWith(local)) {
      return false;
    }
    const colon = name.indexOf(':');
    return (
      name.slice(colon + 1) === local &&
      this.scope.get(name.slice(0, Math.max(colon, 0))) === namespace
    );
  }
}

function scopeOf(source: string, outer: Scope): Scope {
  if (!source.includes('xmlns')) {
    return outer;
  }
  const scope = new Map(outer);
  for (const [, name = '', double, single] of source.matchAll(XML_ATTRIBUTE)) {
    if (name === 'xmlns' || name.startsWith('xmlns:')) {
      scope.set(name.slice('xmlns:'.length), decoded(double ?? single ?? ''));
    }
  }
  if (scope.size > XML_MAX_NAMESPACES) {
    throw broken();
  }
  return scope;
}

/** The end of the thing that starts here, or -1 when nothing of the kind starts here. */
function endOf(xml: string, at: number, { start, end }: { start: string; end: string }): number {
  if (!xml.startsWith(start, at)) {
    return -1;
  }
  const found = xml.indexOf(end, at + start.length);
  if (found === -1) {
    throw broken();
  }
  return found + end.length;
}

function asideEnd(xml: string, at: number): number {
  return Math.max(...XML_ASIDES.map((kind) => endOf(xml, at, kind)));
}

/**
 * The tags and text of a well-formed XML part, one at a time, so that a large sheet needs no tree in
 * memory. A document type is refused before this runs; an entity it would define is an error here.
 */
export function* xmlTokens(xml: string, maxDepth: number): Generator<XmlToken> {
  const open: XmlTag[] = [];
  let scope: Scope = new Map();
  const scopes: Scope[] = [];
  let at = xml.indexOf('<');
  while (at !== -1 && at < xml.length) {
    const aside = asideEnd(xml, at);
    const cdata = aside === -1 ? endOf(xml, at, XML_CDATA) : -1;
    let next = Math.max(aside, cdata);
    if (cdata !== -1) {
      const text = xml.slice(at + XML_CDATA.start.length, cdata - XML_CDATA.end.length);
      yield { kind: 'text', text };
    }
    if (next === -1) {
      assertTagFits(xml, at);
      XML_TAG.lastIndex = at;
      const [whole, closing, name = '', source = '', selfClosing] = XML_TAG.exec(xml) ?? [];
      if (whole === undefined) {
        throw broken();
      }
      next = at + whole.length;
      if (closing === '/') {
        const tag = open.pop();
        if (tag?.name !== name || source !== '') {
          throw broken();
        }
        scope = scopes.pop() ?? scope;
        yield { kind: 'close', tag };
      } else {
        scopes.push(scope);
        scope = scopeOf(source, scope);
        const tag = new XmlTag(name, source, scope);
        yield { kind: 'open', tag };
        if (selfClosing === '/') {
          scope = scopes.pop() ?? scope;
          yield { kind: 'close', tag };
        } else {
          open.push(tag);
          assertWithin('depth', open.length, maxDepth);
        }
      }
    }
    at = xml.indexOf('<', next);
    const text = xml.slice(next, at === -1 ? xml.length : at);
    if (text !== '' && open.length > 0) {
      yield { kind: 'text', text: decoded(text) };
    }
  }
  if (open.length > 0) {
    throw broken();
  }
}
