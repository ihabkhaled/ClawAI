import {
  XML_COMMENT_OR_CDATA_RE,
  XML_DOCTYPE_SUBSET_RE,
  XML_ENTITY_DECLARATION_RE,
  XML_TAG_RE,
} from '../constants/catalog-reader.constants';

/** The deepest element nesting in `xml`, counted tag by tag in one pass. */
export function xmlNestingDepth(xml: string): number {
  const bare = xml.replaceAll(XML_COMMENT_OR_CDATA_RE, '');
  let depth = 0;
  let deepest = 0;
  for (const match of bare.matchAll(XML_TAG_RE)) {
    if (match[3] === '/') {
      continue;
    }
    depth = match[1] === '/' ? Math.max(0, depth - 1) : depth + 1;
    deepest = Math.max(deepest, depth);
  }
  return deepest;
}

/**
 * Whether a downloaded XML body may be handed to the readers: no entity declaration and no internal DTD subset (the
 * readers never expand entities, this refuses the attempt outright), not longer than `maxChars`, not nested deeper
 * than `maxDepth`. A refused body is a failed read, never a partial one.
 */
export function isXmlSafeToRead(xml: string, maxChars: number, maxDepth: number): boolean {
  return (
    xml.length <= maxChars &&
    !XML_ENTITY_DECLARATION_RE.test(xml) &&
    !XML_DOCTYPE_SUBSET_RE.test(xml) &&
    xmlNestingDepth(xml) <= maxDepth
  );
}
