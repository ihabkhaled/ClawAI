/* oxlint-disable security/detect-object-injection -- indexes are positions inside arrays this file sized itself */
import { MOTION_ELLIPSIS } from './motion.constants';

// oxlint-disable-next-line no-control-regex -- removing control characters is the whole point
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

export interface CleanedText {
  text: string;
  changed: boolean;
}

export const cleanText = (value: string): CleanedText => {
  const text = value
    .replaceAll(/\r\n?/g, '\n')
    .replaceAll(CONTROL, '')
    .replaceAll(/[^\S\n]+/g, ' ')
    .replaceAll(/ ?\n ?/g, '\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();
  return { text, changed: text !== value };
};

export interface ShortenedText {
  text: string;
  shortened: boolean;
}

/** Cuts at the last word break that keeps at least half the room; text without spaces (CJK) is cut at a letter. */
export const shortenAtWord = (value: string, max: number): ShortenedText => {
  const letters = [...value];
  if (letters.length <= max) return { text: value, shortened: false };
  const room = Math.max(1, max - 1);
  const head = letters.slice(0, room);
  let cut = head.length;
  for (let index = head.length - 1; index >= Math.floor(room / 2); index -= 1) {
    if (/\s/.test(head[index] ?? '')) {
      cut = index;
      break;
    }
  }
  const text = head
    .slice(0, cut)
    .join('')
    .trimEnd()
    .replace(/[,;:.\-–—]+$/, '');
  return { text: `${text}${MOTION_ELLIPSIS}`, shortened: true };
};
