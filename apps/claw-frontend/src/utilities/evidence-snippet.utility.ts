const HIGH_SURROGATE_START = 0xd800;
const HIGH_SURROGATE_END = 0xdbff;
const ELLIPSIS = '…';

/**
 * A snippet cut to `maxChars` with an ellipsis; text that already fits is returned as it is. Never leaves half of
 * an emoji (a lone high surrogate) at the cut.
 */
export function previewSnippet(text: string, maxChars: number | undefined): string {
  if (maxChars === undefined || text.length <= maxChars) {
    return text;
  }
  const last = text.charCodeAt(maxChars - 1);
  const end = last >= HIGH_SURROGATE_START && last <= HIGH_SURROGATE_END ? maxChars - 1 : maxChars;
  return `${text.slice(0, end).trimEnd()}${ELLIPSIS}`;
}
