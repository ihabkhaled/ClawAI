import { FileErrorCode } from '@claw/shared-types';

import { DataError } from '../data.error';
import { XML_MAX_TAG_CHARS } from '../xml.constants';

/**
 * Where the tag that starts at `from` ends: the `>` outside quotes. Null when a `<` comes first (a
 * quoted value cannot hold one) or the text ends. One pass, so a tag of any length costs its length;
 * a repeat in a pattern would overflow the stack on a tag with millions of attributes.
 */
export function tagEnd(xml: string, from: number): number | null {
  let quote = '';
  for (let at = from; at < xml.length; at += 1) {
    const char = xml.charAt(at);
    if (char === '<') {
      return null;
    }
    if (quote !== '') {
      quote = char === quote ? '' : quote;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      return at;
    }
  }
  return null;
}

/** A tag with more attributes than any program writes: the libraries that read it cost its length squared. */
export function assertTagFits(xml: string, at: number): void {
  const end = tagEnd(xml, at + 1);
  if (end !== null && end - at > XML_MAX_TAG_CHARS) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'workbook' });
  }
}

/** Every tag of an XML text is short enough; the text between tags is skipped, not measured. */
export function assertTagsFit(xml: string): void {
  for (let at = xml.indexOf('<'); at !== -1; at = xml.indexOf('<', at + 1)) {
    assertTagFits(xml, at);
  }
}
