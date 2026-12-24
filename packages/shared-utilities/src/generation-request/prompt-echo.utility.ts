// invariant(domain): below this many letters or digits left once the request is removed, nothing was
// written. A real file that quotes the request always adds far more than this around it.
const MIN_OWN_CHARS = 12;

function normalise(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * True when a "file content" is only the request handed back (ADR-315): blank, or the request itself
 * with nothing of substance around it. A file is never made from that.
 */
export function isEmptyOrPromptEcho(content: string, prompt: string): boolean {
  if (content.trim().length === 0) {
    return true;
  }
  // Symbols alone (a drawing in characters) are content; only the request handed back is not.
  const written = normalise(content);
  const asked = normalise(prompt);
  if (asked.length === 0 || !written.includes(asked)) {
    return false;
  }
  if (written === asked) {
    return true;
  }
  return written.split(asked).join(' ').replaceAll(' ', '').length < MIN_OWN_CHARS;
}
