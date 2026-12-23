import { FILE_FORMAT_FAMILY, FileFormat, type FileInputFamily, Locale } from '@claw/shared-types';
import { normalizeFileText } from '../utilities/file-normalize.utility';
import {
  FILE_FORMAT_ALIASES_BY_LOCALE,
  FILE_FORMAT_ALIASES_OTHER,
  FILE_FORMAT_LOOSE_TERMS,
  FILE_FORMAT_SOFT_TERMS,
  type FormatAliases,
} from './file-format-aliases.constants';

function aliasEntries(table: FormatAliases): [string, FileFormat][] {
  const entries = Object.entries(table) as [FileFormat, readonly string[]][];
  return entries.flatMap(([format, terms]) =>
    terms.map((term): [string, FileFormat] => [normalizeFileText(term), format]),
  );
}

/** Every spelling, longest first so "word document" wins over "word". */
export const FILE_ALL_TERMS: readonly (readonly [string, FileFormat])[] = [
  ...Object.values(FileFormat).map((format): [string, FileFormat] => [format, format]),
  ...Object.values(FILE_FORMAT_ALIASES_BY_LOCALE).flatMap((table) => aliasEntries(table)),
  ...aliasEntries(FILE_FORMAT_ALIASES_OTHER),
].sort((left, right) => right[0].length - left[0].length);

export const FILE_FORMAT_BY_TERM: ReadonlyMap<string, FileFormat> = new Map(FILE_ALL_TERMS);

export const FILE_SOFT_TERM_SET: ReadonlySet<string> = new Set(
  FILE_FORMAT_SOFT_TERMS.map(normalizeFileText),
);

export const FILE_LOOSE_TERM_SET: ReadonlySet<string> = new Set(
  FILE_FORMAT_LOOSE_TERMS.map(normalizeFileText),
);

/** Extensions and English names: the English keyword lists already judge these. */
export const FILE_ENGLISH_TERMS: ReadonlySet<string> = new Set<string>([
  ...Object.values(FileFormat),
  ...aliasEntries(FILE_FORMAT_ALIASES_BY_LOCALE[Locale.EN]).map(([term]) => term),
]);

export const FILE_FAMILY_BY_FORMAT: ReadonlyMap<string, FileInputFamily> = new Map(
  Object.entries(FILE_FORMAT_FAMILY),
);
