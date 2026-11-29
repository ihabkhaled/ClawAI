import {
  SAML_ATTRIBUTE_ELEMENT,
  SAML_ATTRIBUTE_NAME_MARKER,
  SAML_ATTRIBUTE_VALUE_ELEMENT,
  SAML_CLOSING_TAG_START,
  SAML_QUOTE,
  SAML_TAG_END,
  SAML_TAG_START,
} from '../constants/saml.constants';
import type {
  SamlAttributeBlock,
  SamlAttributeIndex,
  SamlElement,
  SamlElementMatch,
  SamlOpening,
} from '../types/saml.types';

/**
 * Forward scans that find the pieces of a SAML response the verifier needs.
 *
 * They replaced seven regular expressions (`<prefix?Name[^>]*>…</prefix?Name>`).
 * The callback that posts a response is public and the body may be about 100 kB,
 * and those patterns re-scanned the rest of the text from every opening tag that
 * never closed: a response of repeated `<Issuer` held the thread for minutes
 * (60,000 characters of an `Attribute` opening tag with a `Name` took 75 seconds,
 * the time growing with the cube of the length). Here every character is looked
 * at a few times at most, and the answers are the same as the patterns gave on
 * every text they were compared on, malformed ones included.
 *
 * The rule each scan keeps from the patterns: an opening tag ends at the FIRST
 * `>` after its name, and a closing tag is the first one of the element's
 * spellings after that.
 */

/** The opening text of `element` that starts at `at`, if any. */
function openerAt(xml: string, at: number, element: SamlElement): string | undefined {
  return element.openers.find((candidate) => xml.startsWith(candidate, at));
}

/** The first opening tag of `element` at or after `from`. */
function nextOpening(xml: string, from: number, element: SamlElement): SamlOpening | null {
  let start = xml.indexOf(SAML_TAG_START, from);
  while (start !== -1) {
    const opener = openerAt(xml, start, element);
    if (opener !== undefined) return { start, nameEnd: start + opener.length };
    start = xml.indexOf(SAML_TAG_START, start + 1);
  }
  return null;
}

/** Length of the closing tag of `element` that starts at `at`, or -1. */
function closingLengthAt(xml: string, at: number, element: SamlElement): number {
  const closer = element.closers.find((candidate) => xml.startsWith(candidate, at));
  return closer === undefined ? -1 : closer.length;
}

/** The first closing tag of `element` that starts at or after `from`. */
function firstClosing(
  xml: string,
  from: number,
  element: SamlElement,
): { start: number; end: number } | null {
  let at = xml.indexOf(SAML_CLOSING_TAG_START, from);
  while (at !== -1) {
    const length = closingLengthAt(xml, at, element);
    if (length !== -1) return { start: at, end: at + length };
    at = xml.indexOf(SAML_CLOSING_TAG_START, at + 1);
  }
  return null;
}

/**
 * The text of the first `element` whose opening tag is followed by at least one
 * character that is not `<` and then the element's closing tag, or null. The
 * same answer as `/<(prefix)?Name[^>]*>([^<]+)<\/(prefix)?Name>/.exec(xml)?.[1]`.
 *
 * An opening tag that fails (empty text, or another tag follows) lets the next
 * one try. Opening tags before the same `>` share it, and so share the `<` after
 * it: both are looked up once. When either is missing no later tag can have it.
 */
export function findElementText(xml: string, element: SamlElement): string | null {
  let from = 0;
  let tagEnd = -1;
  let textEnd = -1;
  for (;;) {
    const opening = nextOpening(xml, from, element);
    if (opening === null) return null;
    if (tagEnd < opening.nameEnd) {
      tagEnd = xml.indexOf(SAML_TAG_END, opening.nameEnd);
      if (tagEnd === -1) return null;
      textEnd = xml.indexOf(SAML_TAG_START, tagEnd + 1);
      if (textEnd === -1) return null;
    }
    if (textEnd > tagEnd + 1 && closingLengthAt(xml, textEnd, element) !== -1) {
      return xml.slice(tagEnd + 1, textEnd);
    }
    from = opening.start + 1;
  }
}

/**
 * The first `element` at or after `from`, from its opening tag to its closing
 * tag, or null. The same answer as the lazy pattern
 * `/<(prefix)?Name[^>]*>([\s\S]*?)<\/(prefix)?Name>/` (the first match from `from`).
 *
 * The first opening tag decides: if there is no `>` after it, or no closing tag
 * after that `>`, there is none after any later opening tag either.
 */
export function findElement(
  xml: string,
  element: SamlElement,
  from: number,
): SamlElementMatch | null {
  const opening = nextOpening(xml, from, element);
  if (opening === null) return null;
  const tagEnd = xml.indexOf(SAML_TAG_END, opening.nameEnd);
  if (tagEnd === -1) return null;
  const closing = firstClosing(xml, tagEnd + 1, element);
  if (closing === null) return null;
  return {
    start: opening.start,
    end: closing.end,
    innerStart: tagEnd + 1,
    innerEnd: closing.start,
  };
}

/** Every `AttributeValue` text inside `inner`, trimmed, in order. */
export function findAttributeValues(inner: string): string[] {
  const values: string[] = [];
  let from = 0;
  for (;;) {
    const match = findElement(inner, SAML_ATTRIBUTE_VALUE_ELEMENT, from);
    if (match === null) return values;
    values.push(inner.slice(match.innerStart, match.innerEnd).trim());
    from = match.end;
  }
}

/**
 * Every `Attribute` element that names itself, in order. The same list as running
 * `/<(prefix)?Attribute[^>]*Name="([^"]+)"[^>]*>([\s\S]*?)<\/(prefix)?Attribute>/g`
 * over the text and reading each match's name and inner text.
 *
 * The pattern read `[^>]*Name="` greedily: the LAST `Name="` before the tag's `>`
 * that the rest of the match allows. The name then runs to the next quote, which
 * may lie past that `>` (a name can hold `>`), and the tag ends at the first `>`
 * after the name. These are the same, in the same order of preference.
 */
export function findAttributeBlocks(xml: string): SamlAttributeBlock[] {
  const index = indexAttributeMarkers(xml);
  const blocks: SamlAttributeBlock[] = [];
  let from = 0;
  for (;;) {
    const block = nextAttributeBlock(xml, from, index);
    if (block === null) return blocks;
    blocks.push(block);
    from = block.end;
  }
}

function indexAttributeMarkers(xml: string): SamlAttributeIndex {
  const namePositions: number[] = [];
  let at = xml.indexOf(SAML_ATTRIBUTE_NAME_MARKER);
  while (at !== -1) {
    namePositions.push(at);
    at = xml.indexOf(SAML_ATTRIBUTE_NAME_MARKER, at + SAML_ATTRIBUTE_NAME_MARKER.length);
  }
  const lastClosing = Math.max(
    ...SAML_ATTRIBUTE_ELEMENT.closers.map((closer) => xml.lastIndexOf(closer)),
  );
  return {
    namePositions,
    lastQuote: xml.lastIndexOf(SAML_QUOTE),
    lastTagEnd: xml.lastIndexOf(SAML_TAG_END),
    lastTagEndBeforeClosing: lastClosing > 0 ? xml.lastIndexOf(SAML_TAG_END, lastClosing - 1) : -1,
  };
}

/**
 * The first `Attribute` at or after `from` that matches. All opening tags before
 * one `>` have the same `Name="` candidates (later ones have fewer), so when the
 * first fails the rest of them do and the scan moves past that `>`.
 */
function nextAttributeBlock(
  xml: string,
  from: number,
  index: SamlAttributeIndex,
): SamlAttributeBlock | null {
  let search = from;
  for (;;) {
    const opening = nextOpening(xml, search, SAML_ATTRIBUTE_ELEMENT);
    if (opening === null || opening.nameEnd > index.lastTagEnd) return null;
    const tagEnd = xml.indexOf(SAML_TAG_END, opening.nameEnd);
    const block = lastNamedAttribute(xml, index, opening.nameEnd, tagEnd);
    if (block !== null) return block;
    search = tagEnd + 1;
  }
}

/**
 * The match whose `Name="` is the last one in `[low, tagEnd)` that lets the rest
 * of the pattern match: the pattern's greedy `[^>]*` tries the last one first.
 */
function lastNamedAttribute(
  xml: string,
  index: SamlAttributeIndex,
  low: number,
  tagEnd: number,
): SamlAttributeBlock | null {
  const first = firstPositionFrom(index.namePositions, low);
  for (let at = firstPositionFrom(index.namePositions, tagEnd) - 1; at >= first; at -= 1) {
    const markerAt = index.namePositions.at(at);
    const block = markerAt === undefined ? null : attributeAt(xml, index, markerAt);
    if (block !== null) return block;
  }
  return null;
}

/** The attribute named at `markerAt` (where `Name="` starts), or null when the rest cannot match. */
function attributeAt(
  xml: string,
  index: SamlAttributeIndex,
  markerAt: number,
): SamlAttributeBlock | null {
  const nameStart = markerAt + SAML_ATTRIBUTE_NAME_MARKER.length;
  if (nameStart > index.lastQuote) return null;
  const nameEnd = xml.indexOf(SAML_QUOTE, nameStart);
  // The name is one or more characters that are not a quote.
  if (nameEnd === nameStart) return null;
  // The tag ends at the first `>` after the name, and a closing tag has to follow it. That is
  // so exactly when some `>` lies between the name and the last closing tag, which the index
  // already knows: asking here, rather than searching for the `>` first, keeps a text of
  // thousands of `Name="` markers and one far `>` from searching to it once per marker.
  if (nameEnd + 1 > index.lastTagEndBeforeClosing) return null;
  const tagEnd = xml.indexOf(SAML_TAG_END, nameEnd + 1);
  const closing = firstClosing(xml, tagEnd + 1, SAML_ATTRIBUTE_ELEMENT);
  if (closing === null) return null;
  return {
    name: xml.slice(nameStart, nameEnd),
    inner: xml.slice(tagEnd + 1, closing.start),
    end: closing.end,
  };
}

/** Index in the ascending `positions` of the first one that is at least `value`. */
function firstPositionFrom(positions: readonly number[], value: number): number {
  let low = 0;
  let high = positions.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((positions.at(middle) ?? 0) < value) low = middle + 1;
    else high = middle;
  }
  return low;
}
