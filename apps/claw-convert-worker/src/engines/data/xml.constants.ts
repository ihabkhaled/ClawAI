/** One tag. Linear: every attribute starts with a space its name and value cannot hold outside quotes. */
export const XML_TAG =
  // eslint-disable-next-line security/detect-unsafe-regex
  /<(\/?)([^\s<>/="']+)((?:\s+[^\s<>/="']+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
export const XML_ATTRIBUTE = /([^\s<>/="']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
export const XML_REFERENCE = /&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));|&/gi;
export const XML_NAMED: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);

// invariant(security): the names in force are copied for every tag that adds one; no program needs more
export const XML_MAX_NAMESPACES = 200;

// invariant(security): the workbook library takes the square of a tag's attributes (9 s for 12 MB), and
// the tag pattern overflows the stack; no program writes a tag of this size (a cell's text is not in one)
export const XML_MAX_TAG_CHARS = 2_097_152;

/** What stands between two tags and is not text for the reader, with what ends it. */
export const XML_ASIDES = [
  { start: '<!--', end: '-->' },
  { start: '<?', end: '?>' },
] as const;
export const XML_CDATA = { start: '<![CDATA[', end: ']]>' } as const;
