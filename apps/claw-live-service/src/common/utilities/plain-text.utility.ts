import { LINK_PATTERN, LINK_REMOVAL_MAX_PASSES, MARKUP_PATTERN } from './plain-text.constants';

function tokens(pattern: RegExp, text: string): string[] {
  pattern.lastIndex = 0;
  return [...text.matchAll(pattern)].map((match) => match[0].toLowerCase());
}

/**
 * True when `output` carries a link or markup that `source` does not (ADR-217 rule):
 * a model reply may restate the stream, never inject a destination or HTML into it.
 */
export function introducesLinksOrMarkup(output: string, source: string): boolean {
  const lowerSource = source.toLowerCase();
  const added = [...tokens(LINK_PATTERN, output), ...tokens(MARKUP_PATTERN, output)];
  return added.some((token) => !lowerSource.includes(token));
}

/** Third-party text with every link and markup removed, before it reaches a prompt or a card. */
export function withoutLinksOrMarkup(text: string): string {
  let current = text;
  // One removal can leave a new link or tag behind, so it runs until nothing changes.
  for (let pass = 0; pass < LINK_REMOVAL_MAX_PASSES; pass += 1) {
    const next = current.replaceAll(MARKUP_PATTERN, ' ').replaceAll(LINK_PATTERN, ' ');
    if (next === current) break;
    current = next;
  }
  return current.replaceAll(/ {2,}/gu, ' ').trim();
}

export function carriesLinkOrMarkup(text: string): boolean {
  return withoutLinksOrMarkup(text) !== text.replaceAll(/ {2,}/gu, ' ').trim();
}
