import { FileFormat } from '@claw/shared-types';

import { SHARED_TAG, SRT_EFFECT, SRT_TAG, SUBTITLE_ENTITIES, TAG } from './subtitle.constants';

/** `i.loud` and `I` are `<i>`; a voice, a colour, a language or a time has no shared form. */
function sharedTag(inside: string): string {
  const [name = ''] = inside.toLowerCase().split(/[.\s]/u);
  return /^\/?[biu]$/u.test(name) ? `<${name}>` : '';
}

/** The words of a cue as every format shares them, and whether something else was left out. */
export function readCueText(
  text: string,
  format: FileFormat,
): { text: string; isReduced: boolean } {
  if (format === FileFormat.VTT) {
    const kept = text.replaceAll(TAG, (_, inside: string) => sharedTag(inside));
    return {
      text: kept.replaceAll(/&\w+;/gu, (name) => SUBTITLE_ENTITIES.get(name) ?? name),
      isReduced: kept.length !== text.length,
    };
  }
  if (format !== FileFormat.SRT) {
    return { text, isReduced: false };
  }
  const kept = text
    .replaceAll(SRT_EFFECT, '')
    .replaceAll(SRT_TAG, (tag) => sharedTag(tag.slice(1, -1)));
  return { text: kept, isReduced: kept.length !== text.length };
}

/** VTT reads `&` and `<` as markup, so a word with one must be escaped or players drop it. */
export function writeCueText(text: string, format: FileFormat): string {
  if (format === FileFormat.TXT) {
    return text.replaceAll(SHARED_TAG, '');
  }
  return format === FileFormat.VTT
    ? text.replaceAll('&', '&amp;').replaceAll(/<(?!\/?[biu]>)/gu, '&lt;')
    : text;
}
