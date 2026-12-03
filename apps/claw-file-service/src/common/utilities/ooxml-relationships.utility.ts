import {
  OOXML_ALLOWED_EXTERNAL_RELATIONSHIP_TYPES,
  OOXML_ALLOWED_XML_ENCODINGS,
  UTF8_BOM_BYTES,
  XML_WHITESPACE,
} from '../../modules/files/constants/ooxml.constants';
import type {
  RelationshipPartVerdict,
  RelationshipTag,
} from '../../modules/files/types/ooxml-package.types';

/**
 * Decides one OPC relationship part (`*.rels`), FAIL CLOSED.
 *
 * There is no XML parser in this service's dependencies, so this is a strict, quote-aware tokenizer for the one
 * tiny, fixed shape a relationship part has, and it refuses everything it does not fully understand, so that a
 * file Word, Excel or LibreOffice would read differently is refused rather than waved through:
 *
 * - only UTF-8 or UTF-16 (BOM) text, no NUL, and a declared encoding in the same list;
 * - no `<!` (DOCTYPE, ENTITY, comment, CDATA) and no processing instruction after the XML declaration;
 * - inside a Relationship element: no `&` (an entity reference is never legitimate there), no `<`, no duplicate
 *   attribute, attributes in single or double quotes with any whitespace between them, `>` inside a value is value;
 * - `TargetMode` is `Internal` or `External` (case and padding ignored), anything else is refused;
 * - External is allowed ONLY for the whole hyperlink type URI; every other type, or none, is refused.
 */
export function judgeRelationshipPart(bytes: Buffer): RelationshipPartVerdict {
  const text = decodePart(bytes);
  if (text === null || text.includes('\0')) {
    return 'unreadable';
  }
  const body = stripXmlDeclaration(text);
  if (body === null || body.includes('<!') || body.includes('<?')) {
    return 'unreadable';
  }
  let position = body.indexOf('<');
  while (position !== -1) {
    const tag = readTag(body, position);
    if (tag === null) {
      return 'unreadable';
    }
    if (tag.localName.toLowerCase() === 'relationship') {
      const verdict = judgeRelationship(tag.attributes);
      if (verdict !== 'ok') {
        return verdict;
      }
    }
    position = body.indexOf('<', tag.end);
  }
  return 'ok';
}

function decodePart(bytes: Buffer): string | null {
  const littleEndian = bytes[0] === 0xff && bytes[1] === 0xfe;
  if (littleEndian || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    const units = bytes.subarray(2);
    if (units.length % 2 !== 0) {
      return null;
    }
    // Byte-swapped by hand: TextDecoder knows `utf-16be` only in builds with full ICU.
    return (littleEndian ? units : Buffer.from(units).swap16()).toString('utf16le');
  }
  try {
    const hasBom = bytes.subarray(0, UTF8_BOM_BYTES.length).equals(Buffer.from(UTF8_BOM_BYTES));
    const start = hasBom ? UTF8_BOM_BYTES.length : 0;
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start));
  } catch {
    return null;
  }
}

/** Drops a leading `<?xml ... ?>`, refusing a declared encoding that is not UTF-8 / UTF-16. */
function stripXmlDeclaration(text: string): string | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith('<?xml')) {
    return trimmed;
  }
  const end = trimmed.indexOf('?>');
  if (end === -1) {
    return null;
  }
  const declaration = trimmed.slice(0, end);
  const encoding = /\sencoding\s*=\s*(?:"([^"]*)"|'([^']*)')/iu.exec(declaration);
  const declared = (encoding?.[1] ?? encoding?.[2])?.trim().toLowerCase();
  return declared !== undefined && !OOXML_ALLOWED_XML_ENCODINGS.has(declared)
    ? null
    : trimmed.slice(end + 2);
}

/** Reads one tag from `<` to its closing `>` (a `>` inside a quoted value does not close it). */
function readTag(text: string, start: number): RelationshipTag | null {
  let cursor = start + 1;
  const closing = text.charAt(cursor) === '/';
  if (closing) {
    cursor += 1;
  }
  const nameStart = cursor;
  while (
    cursor < text.length &&
    !XML_WHITESPACE.has(text.charAt(cursor)) &&
    !'/>'.includes(text.charAt(cursor))
  ) {
    cursor += 1;
  }
  const name = text.slice(nameStart, cursor);
  if (name === '' || name.includes('<') || name.includes('"') || name.includes("'")) {
    return null;
  }
  const localName = name.slice(name.lastIndexOf(':') + 1);
  const attributes = new Map<string, string>();
  for (;;) {
    while (XML_WHITESPACE.has(text.charAt(cursor))) {
      cursor += 1;
    }
    const current = text.charAt(cursor);
    if (current === '') {
      return null;
    }
    if (current === '>') {
      return { localName, attributes: closing ? new Map() : attributes, end: cursor + 1 };
    }
    if (current === '/') {
      return text.charAt(cursor + 1) !== '>' ? null : { localName, attributes, end: cursor + 2 };
    }
    const attribute = readAttribute(text, cursor);
    if (attribute === null) {
      return null;
    }
    // Duplicates are not well-formed, and a reader may keep the first or the last: refuse both.
    if (attributes.has(attribute.name)) {
      return null;
    }
    attributes.set(attribute.name, attribute.value);
    cursor = attribute.end;
  }
}

function readAttribute(
  text: string,
  start: number,
): { name: string; value: string; end: number } | null {
  let cursor = start;
  while (
    cursor < text.length &&
    !XML_WHITESPACE.has(text.charAt(cursor)) &&
    !'=/>'.includes(text.charAt(cursor))
  ) {
    cursor += 1;
  }
  const rawName = text.slice(start, cursor);
  while (XML_WHITESPACE.has(text.charAt(cursor))) {
    cursor += 1;
  }
  if (rawName === '' || text.charAt(cursor) !== '=') {
    return null;
  }
  cursor += 1;
  while (XML_WHITESPACE.has(text.charAt(cursor))) {
    cursor += 1;
  }
  const quote = text.charAt(cursor);
  if (quote !== '"' && quote !== "'") {
    return null;
  }
  const close = text.indexOf(quote, cursor + 1);
  if (close === -1) {
    return null;
  }
  // A prefix does not make `x:TargetMode` a different attribute here: it is read as TargetMode.
  const name = rawName.slice(rawName.lastIndexOf(':') + 1).toLowerCase();
  return { name, value: text.slice(cursor + 1, close), end: close + 1 };
}

function judgeRelationship(attributes: Map<string, string> | null): RelationshipPartVerdict {
  if (attributes === null) {
    return 'unreadable';
  }
  for (const value of attributes.values()) {
    if (value.includes('&') || value.includes('<')) {
      return 'unreadable';
    }
  }
  const mode = attributes.get('targetmode')?.trim().toLowerCase();
  if (mode === undefined || mode === 'internal') {
    return 'ok';
  }
  if (mode !== 'external') {
    return 'external';
  }
  const type = attributes.get('type')?.trim().toLowerCase() ?? '';
  return OOXML_ALLOWED_EXTERNAL_RELATIONSHIP_TYPES.has(type) ? 'ok' : 'external';
}
