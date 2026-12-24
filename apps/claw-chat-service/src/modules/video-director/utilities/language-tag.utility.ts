import {
  STORYBOARD_LANGUAGE_MAX_SUBTAGS,
  STORYBOARD_LANGUAGE_PRIMARY_PATTERN,
  STORYBOARD_LANGUAGE_SUBTAG_PATTERN,
} from '../constants/video-director.constants';

/** A short language tag: two or three letters, then up to three dash-separated codes ("en", "pt-BR"). */
export function isLanguageTag(value: string): boolean {
  const [primary = '', ...subtags] = value.split('-');
  return (
    STORYBOARD_LANGUAGE_PRIMARY_PATTERN.test(primary) &&
    subtags.length <= STORYBOARD_LANGUAGE_MAX_SUBTAGS &&
    subtags.every((subtag) => STORYBOARD_LANGUAGE_SUBTAG_PATTERN.test(subtag))
  );
}
