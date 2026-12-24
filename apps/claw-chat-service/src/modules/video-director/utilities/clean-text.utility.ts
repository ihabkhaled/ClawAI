import {
  FORBIDDEN_TEXT,
  HIDDEN_CODE_POINT_RANGES,
  SPACE_RUN_PATTERN,
} from '../constants/video-director.constants';

/** True for a control, zero-width or direction-override character (a tab and a newline are not hidden). */
export function isHiddenCharacter(character: string): boolean {
  const codePoint = character.codePointAt(0) ?? -1;
  return HIDDEN_CODE_POINT_RANGES.some(([first, last]) => codePoint >= first && codePoint <= last);
}

/** True when a raw text holds any hidden character; such a text is refused, not cleaned. */
export function hasHiddenCharacter(value: string): boolean {
  return [...value].some(isHiddenCharacter);
}

export function cleanText(value: string): string {
  return [...value]
    .filter((character) => !isHiddenCharacter(character))
    .join('')
    .replaceAll(SPACE_RUN_PATTERN, ' ')
    .trim();
}

export function isPlainText(value: string): boolean {
  return cleanText(value) === value.trim() && !FORBIDDEN_TEXT.test(value);
}

/** Every string anywhere in a value, so a field this folder does not know is still screened. */
export function collectStrings(value: unknown, found: string[] = []): string[] {
  if (typeof value === 'string') {
    found.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, found);
  } else if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) collectStrings(item, found);
  }
  return found;
}

/** User or file text, made safe to place inside the prompt: cleaned, cut, and quoted as one JSON string. */
export function quoteMaterial(value: string, maxChars: number): string {
  return JSON.stringify(cleanText(value).slice(0, maxChars));
}
