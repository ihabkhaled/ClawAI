import {
  MARKDOWN_HTML_ATTRIBUTE_NAME,
  MARKDOWN_HTML_ATTRIBUTE_VALUE,
  MARKDOWN_HTML_BLOCK_NAME,
  MARKDOWN_HTML_BLOCK_NAMES,
  MARKDOWN_HTML_DECLARATION_START,
  MARKDOWN_HTML_RAW_ENDS,
  MARKDOWN_HTML_RAW_START,
  MARKDOWN_HTML_SPACE,
  MARKDOWN_HTML_TAG_NAME,
} from '@/constants/markdown-table.constants';

/** Where a sticky pattern ends when matched at `from`, or -1. */
function matchEnd(pattern: RegExp, text: string, from: number): number {
  pattern.lastIndex = from;
  return pattern.test(text) ? pattern.lastIndex : -1;
}

function skipSpace(text: string, from: number): number {
  return Math.max(matchEnd(MARKDOWN_HTML_SPACE, text, from), from);
}

/** The position after one attribute (and its value), or -1. */
function attributeEnd(text: string, from: number): number {
  const name = matchEnd(MARKDOWN_HTML_ATTRIBUTE_NAME, text, from);
  if (name < 0) {
    return -1;
  }
  const equals = skipSpace(text, name);
  return text[equals] === '='
    ? matchEnd(MARKDOWN_HTML_ATTRIBUTE_VALUE, text, skipSpace(text, equals + 1))
    : name;
}

/** How many characters close a tag at `at`: `/>`, `>`, or none. */
function closerLength(text: string, at: number): number {
  if (text.startsWith('/>', at)) {
    return 2;
  }
  return text[at] === '>' ? 1 : 0;
}

/** One complete open or closing tag and nothing else on the line, read in a single pass. */
function isLoneHtmlTag(text: string): boolean {
  let index = matchEnd(MARKDOWN_HTML_TAG_NAME, text, 0);
  while (index >= 0) {
    const next = skipSpace(text, index);
    const closer = closerLength(text, next);
    if (closer > 0) {
      return skipSpace(text, next + closer) === text.length;
    }
    if (next === index) {
      return false;
    }
    index = attributeEnd(text, next);
  }
  return false;
}

/** The end markers of an HTML block that a blank line does not close, or null. */
function markedHtmlEnds(text: string): readonly string[] | null {
  if (MARKDOWN_HTML_RAW_START.test(text)) {
    return MARKDOWN_HTML_RAW_ENDS;
  }
  if (text.startsWith('<!--')) {
    return ['-->'];
  }
  if (text.startsWith('<?')) {
    return ['?>'];
  }
  if (text.startsWith('<![CDATA[')) {
    return [']]>'];
  }
  return MARKDOWN_HTML_DECLARATION_START.test(text) ? ['>'] : null;
}

/**
 * The HTML block `text` starts, if any. `ends: null` means a blank line closes it. A lone tag of
 * an unlisted name cannot interrupt a paragraph.
 */
export function htmlBlockStart(
  text: string,
  inParagraph: boolean,
): { ends: readonly string[] | null } | null {
  if (!text.startsWith('<')) {
    return null;
  }
  const ends = markedHtmlEnds(text);
  if (ends !== null) {
    return { ends };
  }
  const name = MARKDOWN_HTML_BLOCK_NAME.exec(text)?.[1]?.toLowerCase();
  if (name !== undefined && MARKDOWN_HTML_BLOCK_NAMES.has(name)) {
    return { ends: null };
  }
  return !inParagraph && isLoneHtmlTag(text) ? { ends: null } : null;
}

export function htmlBlockEndsOn(text: string, ends: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return ends.some((end) => lower.includes(end.toLowerCase()));
}
